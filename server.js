const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const https = require('https');
const fs = require('fs');
const readline = require('readline');
const { URL } = require('url');
const os = require('os');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.static(__dirname));

// Global variables for playlist state & index
const PLAYLIST_FILE = path.join(__dirname, 'playlist.m3u');
let parsedStreams = [];
let playlistStatus = {
  state: 'idle', // 'idle', 'downloading', 'parsing', 'ready', 'error'
  percent: 0,
  downloadedBytes: 0,
  totalBytes: 0,
  loadedStreams: 0,
  error: null
};

// Stream Proxy Endpoint
app.get('/proxy', (req, res) => {
  const targetUrlStr = req.query.url;
  if (!targetUrlStr) {
    return res.status(400).send('Missing "url" parameter');
  }

  let targetUrl;
  try {
    targetUrl = new URL(targetUrlStr);
  } catch (err) {
    return res.status(400).send('Invalid URL format');
  }

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }

  const clientReqModule = targetUrl.protocol === 'https:' ? https : http;
  const headers = { ...req.headers };
  delete headers.host;
  delete headers.connection;

  headers['user-agent'] = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

  const proxyReq = clientReqModule.request(targetUrl, {
    method: 'GET',
    headers: headers,
    rejectUnauthorized: false
  }, (proxyRes) => {
    res.status(proxyRes.statusCode);
    
    Object.entries(proxyRes.headers).forEach(([key, val]) => {
      if (!key.toLowerCase().startsWith('access-control-')) {
        res.setHeader(key, val);
      }
    });

    if (targetUrlStr.endsWith('.ts') || !proxyRes.headers['content-type']) {
      res.setHeader('content-type', 'video/mp2t');
    }

    proxyRes.pipe(res);
  });

  proxyReq.on('error', (err) => {
    console.error('Stream Proxy Error:', err.message);
    if (!res.headersSent) {
      res.status(500).send(`Proxying stream failed: ${err.message}`);
    }
  });

  req.on('close', () => {
    proxyReq.destroy();
  });

  proxyReq.end();
});

// Helper to parse M3U File asynchronously line-by-line (Memory safe)
function parseM3UPlaylist() {
  return new Promise((resolve) => {
    if (!fs.existsSync(PLAYLIST_FILE)) {
      playlistStatus.state = 'idle';
      return resolve([]);
    }

    playlistStatus.state = 'parsing';
    playlistStatus.percent = 100;
    console.log('Parsing local playlist.m3u stream records...');

    const streams = [];
    let currentInfo = null;
    const attrPattern = /(\w+[-]?\w*?)="([^"]*?)"/g;

    const rl = readline.createInterface({
      input: fs.createReadStream(PLAYLIST_FILE, { encoding: 'utf8' }),
      crlfDelay: Infinity
    });

    rl.on('line', (line) => {
      line = line.trim();

      if (line.startsWith('#EXTINF:')) {
        const attrs = {};
        let match;
        // Reset lastIndex for safety
        attrPattern.lastIndex = 0;
        while ((match = attrPattern.exec(line)) !== null) {
          attrs[match[1]] = match[2];
        }

        const commaIndex = line.indexOf(',');
        const title = commaIndex !== -1 ? line.substring(commaIndex + 1) : 'Unknown Channel';

        currentInfo = {
          title: title.trim(),
          tvg_id: attrs['tvg-id'] || attrs['tvg-name'] || '',
          tvg_name: attrs['tvg-name'] || '',
          tvg_logo: attrs['tvg-logo'] || '',
          group_title: attrs['group-title'] || 'Other',
        };
      } else if (line && !line.startsWith('#') && currentInfo) {
        currentInfo.url = line;
        streams.push(currentInfo);
        currentInfo = null;
      }
    });

    rl.on('close', () => {
      parsedStreams = streams;
      playlistStatus.state = 'ready';
      playlistStatus.loadedStreams = streams.length;
      playlistStatus.error = null;
      console.log(`Successfully parsed ${streams.length} channels from playlist.`);
      resolve(streams);
    });

    rl.on('error', (err) => {
      playlistStatus.state = 'error';
      playlistStatus.error = `Parsing error: ${err.message}`;
      console.error('Error parsing M3U:', err);
      resolve([]);
    });
  });
}

// Download remote playlist.m3u API Endpoint
app.get('/download-playlist', (req, res) => {
  const m3uUrlStr = req.query.url;
  if (!m3uUrlStr) {
    return res.status(400).send('Missing "url" parameter');
  }

  let m3uUrl;
  try {
    m3uUrl = new URL(m3uUrlStr);
  } catch (err) {
    return res.status(400).send('Invalid URL');
  }

  if (playlistStatus.state === 'downloading' || playlistStatus.state === 'parsing') {
    return res.status(400).send('Playlist processing is already in progress');
  }

  // Reset status
  playlistStatus = {
    state: 'downloading',
    percent: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    loadedStreams: 0,
    error: null
  };

  res.send({ status: 'started', message: 'Playlist download started in background' });
  console.log(`Starting progressive M3U download from: ${m3uUrlStr}`);

  const clientReqModule = m3uUrl.protocol === 'https:' ? https : http;
  
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  };

  const downloadRequest = clientReqModule.get(m3uUrl, { headers }, (response) => {
    if (response.statusCode !== 200) {
      playlistStatus.state = 'error';
      playlistStatus.error = `Server returned status code: ${response.statusCode}`;
      console.error(`Download failed, status code: ${response.statusCode}`);
      return;
    }

    playlistStatus.totalBytes = parseInt(response.headers['content-length'] || '0', 10);
    
    const fileStream = fs.createWriteStream(PLAYLIST_FILE);
    response.pipe(fileStream);

    response.on('data', (chunk) => {
      playlistStatus.downloadedBytes += chunk.length;
      if (playlistStatus.totalBytes > 0) {
        playlistStatus.percent = Math.floor((playlistStatus.downloadedBytes / playlistStatus.totalBytes) * 100);
      } else {
        // Fallback progress representation if content-length is missing
        playlistStatus.percent = Math.min(99, Math.floor(playlistStatus.downloadedBytes / (1024 * 1024))); // 1% per MB
      }
    });

    fileStream.on('finish', () => {
      fileStream.close();
      console.log('M3U file download completed. Starting parser...');
      parseM3UPlaylist();
    });

    fileStream.on('error', (err) => {
      playlistStatus.state = 'error';
      playlistStatus.error = `File write error: ${err.message}`;
      console.error('File write error during M3U download:', err);
    });
  });

  downloadRequest.on('error', (err) => {
    playlistStatus.state = 'error';
    playlistStatus.error = `Network request failed: ${err.message}`;
    console.error('Network request failed during M3U download:', err);
  });
});

// Playlist Status polling Endpoint
app.get('/playlist-status', (req, res) => {
  res.send(playlistStatus);
});

// Channel Search API Endpoint (Uses keyword lookup matching the Python blueprint)
app.get('/search', (req, res) => {
  const query = req.query.q || '';
  if (!query.trim()) {
    return res.send([]);
  }

  const keywords = query.trim().split(/\s+/).filter(Boolean);
  
  // Search the indexed parsedStreams
  const results = parsedStreams.filter(stream => {
    const searchableText = `${stream.title} ${stream.tvg_id} ${stream.tvg_name} ${stream.group_title}`.toLowerCase();
    return keywords.every(keyword => searchableText.includes(keyword.toLowerCase()));
  });

  // Limit search results returned to client to 100 for high performance
  res.send(results.slice(0, 100));
});

// Helper to get local network IP
function getLocalIp() {
  const interfaces = os.networkInterfaces();
  for (const interfaceName in interfaces) {
    for (const iface of interfaces[interfaceName]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

app.listen(PORT, () => {
  const localIp = getLocalIp();
  console.log('========================================================');
  console.log(` IPTV Web Viewer Server is running successfully!`);
  console.log(` Local App URL:  http://localhost:${PORT}`);
  console.log(` iPhone App URL: http://${localIp}:${PORT}`);
  console.log('========================================================');
  
  // Load local playlist on startup if it exists
  if (fs.existsSync(PLAYLIST_FILE)) {
    parseM3UPlaylist();
  }
});
