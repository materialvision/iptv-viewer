// Application State & DOM Elements
const elements = {
  streamUrlInput: document.getElementById('stream-url'),
  pasteBtn: document.getElementById('paste-btn'),
  proxyToggle: document.getElementById('proxy-toggle'),
  btnPlay: document.getElementById('btn-play'),
  btnStop: document.getElementById('btn-stop'),
  suggestionBanner: document.getElementById('suggestion-banner'),
  suggestionText: document.getElementById('suggestion-text'),
  btnApplySuggestion: document.getElementById('btn-apply-suggestion'),
  btnDismissSuggestion: document.getElementById('btn-dismiss-suggestion'),
  
  // Player
  playerContainer: document.getElementById('player-container'),
  videoPlayer: document.getElementById('video-player'),
  audioOnlyBackdrop: document.getElementById('audio-only-backdrop'),
  btnPip: document.getElementById('btn-pip'),
  btnFullscreen: document.getElementById('btn-fullscreen'),
  btnAudioToggle: document.getElementById('btn-audio-toggle'),
  btnPlayPause: document.getElementById('btn-play-pause'),
  
  // Lists & Status
  historyList: document.getElementById('history-list'),
  btnSaveFavorite: document.getElementById('btn-save-favorite'),
  statusConsole: document.getElementById('status-console'),

  // M3U Playlist Downloader Elements
  m3uUrlInput: document.getElementById('m3u-url-input'),
  btnAutobuildM3u: document.getElementById('btn-autobuild-m3u'),
  btnDownloadM3u: document.getElementById('btn-download-m3u'),
  playlistProgressContainer: document.getElementById('playlist-progress-container'),
  playlistProgressLabel: document.getElementById('playlist-progress-label'),
  playlistProgressPercent: document.getElementById('playlist-progress-percent'),
  playlistProgressBar: document.getElementById('playlist-progress-bar'),
  playlistSearchInput: document.getElementById('playlist-search-input'),
  playlistSearchResults: document.getElementById('playlist-search-results'),
  playlistSearchEmpty: document.getElementById('playlist-search-empty')
};

let appState = {
  currentUrl: '',
  isPlaying: false,
  isAudioOnly: false,
  history: JSON.parse(localStorage.getItem('iptv_history') || '[]'),
  favorites: JSON.parse(localStorage.getItem('iptv_favorites') || '[]'),
  suggestedHlsUrl: '',
  pollIntervalId: null,
  searchTimeoutId: null
};

// Console logger utility
function logStatus(message, type = 'info') {
  const line = document.createElement('div');
  line.className = `status-line ${type}`;
  line.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
  elements.statusConsole.appendChild(line);
  elements.statusConsole.scrollTop = elements.statusConsole.scrollHeight;
}

// Check and offer Xtream Codes URL conversion to HLS
function checkXtreamCodesUrl(urlStr) {
  try {
    const url = new URL(urlStr);
    const pathParts = url.pathname.split('/').filter(Boolean);
    
    if (pathParts.length === 3 && !urlStr.includes('.m3u8')) {
      const [username, password, streamId] = pathParts;
      const hlsUrl = `${url.origin}/live/${username}/${password}/${streamId}.m3u8`;
      
      appState.suggestedHlsUrl = hlsUrl;
      elements.suggestionText.innerHTML = `💡 <strong>Xtream Codes TS format detected.</strong> We recommend playing in native HLS (.m3u8) for best iOS Safari compatibility.`;
      elements.suggestionBanner.style.display = 'flex';
      logStatus('Detected raw Xtream TS stream format. Suggested native HLS rewrite.', 'info');
    } else {
      elements.suggestionBanner.style.display = 'none';
      appState.suggestedHlsUrl = '';
    }
  } catch (e) {
    elements.suggestionBanner.style.display = 'none';
    appState.suggestedHlsUrl = '';
  }
}

// Get the resolved play URL (attaches proxy if toggle is ON)
function getResolvedPlayUrl(urlStr) {
  if (elements.proxyToggle.checked) {
    const origin = window.location.origin;
    return `${origin}/proxy?url=${encodeURIComponent(urlStr)}`;
  }
  return urlStr;
}

// Load stream
function loadAndPlayStream(url) {
  if (!url) return;
  
  appState.currentUrl = url;
  elements.streamUrlInput.value = url;
  checkXtreamCodesUrl(url);
  
  const playUrl = getResolvedPlayUrl(url);
  logStatus(`Loading stream: ${url}`, 'info');
  if (elements.proxyToggle.checked) {
    logStatus('CORS Proxying is enabled.', 'success');
  }

  // Show player container
  elements.playerContainer.style.display = 'flex';
  
  // Set source
  elements.videoPlayer.src = playUrl;
  
  // iOS Safari requires play() to be initiated directly by user click
  elements.videoPlayer.play()
    .then(() => {
      appState.isPlaying = true;
      elements.btnPlayPause.innerHTML = '⏸';
      logStatus('Stream playback started successfully.', 'success');
      setupMediaSession(url);
      addToHistory(url);
    })
    .catch((err) => {
      logStatus(`Playback failed: ${err.message}. Try enabling CORS Proxy or checking the stream URL.`, 'error');
    });
}

// Set up iOS Control Center / Media Session API metadata
function setupMediaSession(streamUrl) {
  if ('mediaSession' in navigator) {
    let name = 'Live IPTV Channel';
    try {
      const url = new URL(streamUrl);
      const parts = url.pathname.split('/').filter(Boolean);
      const id = parts[parts.length - 1] || 'Stream';
      name = `Channel #${id.replace('.m3u8', '').replace('.ts', '')}`;
    } catch (e) {}

    navigator.mediaSession.metadata = new MediaMetadata({
      title: name,
      artist: 'IPTV Web Viewer',
      album: 'Live Stream',
      artwork: [
        { src: 'https://images.unsplash.com/photo-1611162617213-7d7a39e9b1d7?w=512&h=512&fit=crop', sizes: '512x512', type: 'image/jpeg' }
      ]
    });

    navigator.mediaSession.setActionHandler('play', () => {
      elements.videoPlayer.play();
      appState.isPlaying = true;
      elements.btnPlayPause.innerHTML = '⏸';
    });
    
    navigator.mediaSession.setActionHandler('pause', () => {
      elements.videoPlayer.pause();
      appState.isPlaying = false;
      elements.btnPlayPause.innerHTML = '▶';
    });
  }
}

// History & Favorites Storage
function addToHistory(url) {
  if (appState.history.includes(url)) {
    appState.history = appState.history.filter(item => item !== url);
  }
  appState.history.unshift(url);
  if (appState.history.length > 20) appState.history.pop();
  localStorage.setItem('iptv_history', JSON.stringify(appState.history));
  renderHistory();
}

function toggleFavorite(url) {
  if (appState.favorites.includes(url)) {
    appState.favorites = appState.favorites.filter(item => item !== url);
    logStatus('Removed stream from favorites.', 'info');
  } else {
    appState.favorites.push(url);
    logStatus('Added stream to favorites!', 'success');
  }
  localStorage.setItem('iptv_favorites', JSON.stringify(appState.favorites));
  renderHistory();
}

function deleteHistoryItem(url) {
  appState.history = appState.history.filter(item => item !== url);
  localStorage.setItem('iptv_history', JSON.stringify(appState.history));
  renderHistory();
}

function renderHistory() {
  elements.historyList.innerHTML = '';
  
  const allItems = [...appState.favorites, ...appState.history.filter(h => !appState.favorites.includes(h))];
  
  if (allItems.length === 0) {
    elements.historyList.innerHTML = `<div class="empty-state">No stream history yet. Paste a link above to get started.</div>`;
    return;
  }

  allItems.forEach(url => {
    const isFavorite = appState.favorites.includes(url);
    
    const item = document.createElement('div');
    item.className = 'history-item';
    
    const details = document.createElement('div');
    details.className = 'history-item-details';
    
    let displayName = 'Live Stream';
    try {
      const parsed = new URL(url);
      const parts = parsed.pathname.split('/').filter(Boolean);
      const id = parts[parts.length - 1] || 'Stream';
      displayName = `${isFavorite ? '⭐️ ' : ''}Channel #${id.replace('.m3u8', '')}`;
    } catch(e){}

    details.innerHTML = `
      <div class="history-item-name">${displayName}</div>
      <div class="history-item-url">${url}</div>
    `;
    
    details.addEventListener('click', () => {
      loadAndPlayStream(url);
    });

    const actions = document.createElement('div');
    actions.className = 'history-actions';
    
    const favBtn = document.createElement('button');
    favBtn.className = 'btn-action';
    favBtn.innerHTML = isFavorite ? '★' : '☆';
    favBtn.style.color = isFavorite ? 'var(--warning)' : 'var(--text-muted)';
    favBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFavorite(url);
    });

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-action';
    delBtn.innerHTML = '🗑';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteHistoryItem(url);
    });

    actions.appendChild(favBtn);
    actions.appendChild(delBtn);
    
    item.appendChild(details);
    item.appendChild(actions);
    elements.historyList.appendChild(item);
  });
}

// M3U Downloader & Search Functionality

// Autobuild Playlist URL from active IPTV link credentials
function autobuildM3uUrl() {
  const currentVal = elements.streamUrlInput.value.trim();
  if (!currentVal) {
    logStatus('No stream URL active. Paste a stream URL first.', 'error');
    return;
  }

  try {
    const url = new URL(currentVal);
    const pathParts = url.pathname.split('/').filter(Boolean);
    
    // Matches Xtream Codes structure /username/password/stream_id
    // OR matches /live/username/password/stream_id.m3u8
    let username = '';
    let password = '';

    if (pathParts.length === 3) {
      [username, password] = pathParts;
    } else if (pathParts.length === 4 && pathParts[0] === 'live') {
      username = pathParts[1];
      password = pathParts[2];
    }

    if (username && password) {
      // Build standard Xtream M3U URL with m3u8 playlist format for iOS
      const m3uUrl = `${url.origin}/get.php?username=${username}&password=${password}&type=m3u_plus&output=m3u8`;
      elements.m3uUrlInput.value = m3uUrl;
      logStatus(`Autobuilt M3U playlist URL successfully. Ready to download!`, 'success');
    } else {
      // Fallback
      logStatus('Active stream URL is not in standard Xtream Codes credentials format.', 'warning');
    }
  } catch (e) {
    logStatus('Failed to parse active stream URL for autobuilding.', 'error');
  }
}

// Start downloading playlist
function startM3uDownload() {
  const url = elements.m3uUrlInput.value.trim();
  if (!url) {
    logStatus('Please enter or autobuild an M3U playlist URL first.', 'error');
    return;
  }

  logStatus('Sending playlist download request to backend...', 'info');
  elements.playlistProgressContainer.style.display = 'block';
  elements.playlistProgressLabel.textContent = 'Contacting server...';
  elements.playlistProgressPercent.textContent = '0%';
  elements.playlistProgressBar.style.width = '0%';
  elements.playlistSearchInput.disabled = true;

  fetch(`/download-playlist?url=${encodeURIComponent(url)}`)
    .then(res => {
      if (!res.ok) throw new Error('Download request rejected by server');
      return res.json();
    })
    .then(data => {
      logStatus('Server download started. Monitoring progress...', 'info');
      // Begin polling server-side progress
      if (appState.pollIntervalId) clearInterval(appState.pollIntervalId);
      appState.pollIntervalId = setInterval(pollPlaylistStatus, 800);
    })
    .catch(err => {
      logStatus(`Download initiation failed: ${err.message}`, 'error');
      elements.playlistProgressLabel.textContent = 'Connection failed';
    });
}

// Poll Playlist download/parsing status
function pollPlaylistStatus() {
  fetch('/playlist-status')
    .then(res => res.json())
    .then(status => {
      const mbDownloaded = (status.downloadedBytes / (1024 * 1024)).toFixed(1);
      
      if (status.state === 'downloading') {
        elements.playlistProgressLabel.textContent = `Downloading playlist (${mbDownloaded} MB)...`;
        elements.playlistProgressPercent.textContent = `${status.percent}%`;
        elements.playlistProgressBar.style.width = `${status.percent}%`;
      } 
      else if (status.state === 'parsing') {
        elements.playlistProgressLabel.textContent = 'Parsing channels into search index...';
        elements.playlistProgressPercent.textContent = '95%';
        elements.playlistProgressBar.style.width = '95%';
      } 
      else if (status.state === 'ready') {
        clearInterval(appState.pollIntervalId);
        elements.playlistProgressLabel.textContent = 'Playlist loaded!';
        elements.playlistProgressPercent.textContent = '100%';
        elements.playlistProgressBar.style.width = '100%';
        elements.playlistSearchInput.disabled = false;
        elements.playlistSearchInput.placeholder = '🔍 Search downloaded channels...';
        
        logStatus(`M3U Playlist fully loaded! Loaded ${status.loadedStreams} channels. Search is now enabled.`, 'success');
        
        // Render an empty list ready for search
        elements.playlistSearchResults.innerHTML = `
          <div class="empty-state">Loaded ${status.loadedStreams.toLocaleString()} channels. Start typing above to search!</div>
        `;
        
        // Hide progress bar after 2.5 seconds
        setTimeout(() => {
          elements.playlistProgressContainer.style.display = 'none';
        }, 2500);
      } 
      else if (status.state === 'error') {
        clearInterval(appState.pollIntervalId);
        elements.playlistProgressLabel.textContent = 'Download error';
        logStatus(`M3U playlist error: ${status.error}`, 'error');
      }
    })
    .catch(err => {
      console.error('Status poll error:', err);
    });
}

// Perform Server-Side dynamic keyword search (Debounced)
function performPlaylistSearch(query) {
  if (!query.trim()) {
    elements.playlistSearchResults.innerHTML = '';
    return;
  }

  fetch(`/search?q=${encodeURIComponent(query)}`)
    .then(res => res.json())
    .then(results => {
      elements.playlistSearchResults.innerHTML = '';
      
      if (results.length === 0) {
        elements.playlistSearchResults.innerHTML = `
          <div class="empty-state">No matching channels found. Try adjusting keywords.</div>
        `;
        return;
      }

      results.forEach(channel => {
        const item = document.createElement('div');
        item.className = 'history-item';
        
        const details = document.createElement('div');
        details.className = 'history-item-details';
        
        details.innerHTML = `
          <div class="history-item-name">
            📺 ${channel.title}
            <span class="group-title-badge">${channel.group_title}</span>
          </div>
          <div class="history-item-url">${channel.url}</div>
        `;
        
        // Click to load and play immediately
        item.addEventListener('click', () => {
          loadAndPlayStream(channel.url);
          // Auto-scroll mobile screen back up to player viewer smoothly
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });

        item.appendChild(details);
        elements.playlistSearchResults.appendChild(item);
      });
    })
    .catch(err => {
      console.error('Search error:', err);
    });
}

// Check on init if playlist is already loaded on server
function checkStartupPlaylist() {
  fetch('/playlist-status')
    .then(res => res.json())
    .then(status => {
      if (status.state === 'ready' && status.loadedStreams > 0) {
        elements.playlistSearchInput.disabled = false;
        elements.playlistSearchInput.placeholder = `🔍 Search ${status.loadedStreams.toLocaleString()} channels...`;
        elements.playlistSearchResults.innerHTML = `
          <div class="empty-state">Playlist already parsed (${status.loadedStreams.toLocaleString()} channels). Ready to search!</div>
        `;
        logStatus(`Server has active playlist containing ${status.loadedStreams} channels. Search is active.`, 'success');
      }
    })
    .catch(err => console.error('Startup check failed', err));
}

// Event Listeners Configuration
function initEventListeners() {
  // Clipboard paste helper
  elements.pasteBtn.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      elements.streamUrlInput.value = text.trim();
      checkXtreamCodesUrl(text.trim());
      logStatus('Pasted URL from clipboard.', 'info');
    } catch (e) {
      logStatus('Clipboard permission denied or unavailable.', 'error');
    }
  });

  // Check URL as user types
  elements.streamUrlInput.addEventListener('input', (e) => {
    checkXtreamCodesUrl(e.target.value.trim());
  });

  // Suggestion action handlers
  elements.btnApplySuggestion.addEventListener('click', () => {
    if (appState.suggestedHlsUrl) {
      elements.streamUrlInput.value = appState.suggestedHlsUrl;
      elements.suggestionBanner.style.display = 'none';
      logStatus('Rewrote URL to optimized HLS format!', 'success');
      loadAndPlayStream(appState.suggestedHlsUrl);
    }
  });

  elements.btnDismissSuggestion.addEventListener('click', () => {
    elements.suggestionBanner.style.display = 'none';
  });

  // Standard Play / Stop Actions
  elements.btnPlay.addEventListener('click', () => {
    const url = elements.streamUrlInput.value.trim();
    if (url) {
      loadAndPlayStream(url);
    } else {
      logStatus('Please enter a valid stream URL first.', 'error');
    }
  });

  elements.btnStop.addEventListener('click', () => {
    elements.videoPlayer.pause();
    elements.videoPlayer.removeAttribute('src');
    elements.videoPlayer.load();
    appState.isPlaying = false;
    elements.playerContainer.style.display = 'none';
    logStatus('Stream playback stopped and resources released.', 'info');
  });

  // Quick Play / Pause Toggle inside Player
  elements.btnPlayPause.addEventListener('click', () => {
    if (elements.videoPlayer.paused) {
      elements.videoPlayer.play();
      elements.btnPlayPause.innerHTML = '⏸';
      appState.isPlaying = true;
    } else {
      elements.videoPlayer.pause();
      elements.btnPlayPause.innerHTML = '▶';
      appState.isPlaying = false;
    }
  });

  // Picture-in-Picture (Detaching video)
  elements.btnPip.addEventListener('click', async () => {
    if (!document.pictureInPictureEnabled && !elements.videoPlayer.webkitSupportsPresentationMode) {
      logStatus('Picture-in-Picture is not supported by your browser.', 'error');
      return;
    }

    try {
      if (document.pictureInPictureEnabled) {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
          elements.btnPip.classList.remove('active');
          logStatus('Exited Picture-in-Picture mode.', 'info');
        } else {
          await elements.videoPlayer.requestPictureInPicture();
          elements.btnPip.classList.add('active');
          logStatus('Entered Picture-in-Picture successfully! You can close Safari now.', 'success');
        }
      } else if (elements.videoPlayer.webkitSupportsPresentationMode) {
        const currentMode = elements.videoPlayer.webkitPresentationMode;
        const targetMode = currentMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
        elements.videoPlayer.webkitSetPresentationMode(targetMode);
        logStatus(`Toggled presentation mode to ${targetMode}`, 'info');
      }
    } catch (err) {
      logStatus(`Picture-in-Picture error: ${err.message}`, 'error');
    }
  });

  // Native iOS Fullscreen trigger
  elements.btnFullscreen.addEventListener('click', () => {
    const video = elements.videoPlayer;
    if (video.requestFullscreen) {
      video.requestFullscreen();
      logStatus('Entering Fullscreen mode...', 'info');
    } else if (video.webkitEnterFullscreen) {
      video.webkitEnterFullscreen();
      logStatus('Entering iOS webkit native Fullscreen mode...', 'info');
    } else {
      logStatus('Fullscreen is not supported on this browser context.', 'error');
    }
  });

  // Detach Audio Only Background Playback mode
  elements.btnAudioToggle.addEventListener('click', () => {
    appState.isAudioOnly = !appState.isAudioOnly;
    
    if (appState.isAudioOnly) {
      elements.audioOnlyBackdrop.style.display = 'flex';
      elements.btnAudioToggle.classList.add('active');
      logStatus('Audio-Only Mode enabled. You can now lock your phone and continue listening!', 'success');
    } else {
      elements.audioOnlyBackdrop.style.display = 'none';
      elements.btnAudioToggle.classList.remove('active');
      logStatus('Returned to normal Video Mode.', 'info');
    }
  });

  // Add current stream to favorites directly
  elements.btnSaveFavorite.addEventListener('click', () => {
    const url = elements.streamUrlInput.value.trim();
    if (url) {
      toggleFavorite(url);
    }
  });

  // Playlist event handlers
  elements.btnAutobuildM3u.addEventListener('click', autobuildM3uUrl);
  elements.btnDownloadM3u.addEventListener('click', startM3uDownload);

  // Search input with 250ms debounce
  elements.playlistSearchInput.addEventListener('input', (e) => {
    const query = e.target.value;
    clearTimeout(appState.searchTimeoutId);
    appState.searchTimeoutId = setTimeout(() => {
      performPlaylistSearch(query);
    }, 250);
  });
  
  // Track video element events for robust status logs
  elements.videoPlayer.addEventListener('waiting', () => {
    logStatus('Buffering stream data...', 'info');
  });

  elements.videoPlayer.addEventListener('playing', () => {
    logStatus('Stream buffer filled. Playing...', 'success');
  });

  elements.videoPlayer.addEventListener('error', (e) => {
    const errorDetails = elements.videoPlayer.error;
    let message = 'Unknown playback error';
    if (errorDetails) {
      switch (errorDetails.code) {
        case 1: message = 'Playback aborted'; break;
        case 2: message = 'Network connectivity error'; break;
        case 3: message = 'Decode failed (format unsupported)'; break;
        case 4: message = 'Source stream not supported or offline'; break;
      }
    }
    logStatus(`Stream Error: ${message}`, 'error');
  });
}

// App Initialization
window.addEventListener('DOMContentLoaded', () => {
  logStatus('Premium IPTV Viewer initialized successfully.', 'success');
  initEventListeners();
  renderHistory();
  checkStartupPlaylist();
  
  // Pre-fill URL if passed in query string (e.g. ?stream=http://...)
  const params = new URLSearchParams(window.location.search);
  const streamParam = params.get('stream');
  if (streamParam) {
    elements.streamUrlInput.value = streamParam;
    checkXtreamCodesUrl(streamParam);
    logStatus('Loaded stream from URL parameters.', 'info');
  }
});
