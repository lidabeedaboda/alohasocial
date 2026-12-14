const $ = (id) => document.getElementById(id);
const state = {
  ws: null, role: "viewer", id: null, token: null, stream: null,
  peers: new Map(), viewerCount: 0, broadcasterOnline: false,
  reconnectTimer: null, reconnectDelay: 1500, currentScene: "Starting Soon"
};
const rtcConfig = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
};

function toast(message) {
  const el = $("toast"); el.textContent = message; el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2800);
}
function setViewerCount(count) {
  state.viewerCount = count;
  $("viewerCount").textContent = count;
  $("sideViewers").textContent = count;
  $("panelViewers").textContent = `${count} / 50`;
}
function setLive(online) {
  state.broadcasterOnline = online;
  $("livePill").classList.toggle("live", online);
  $("livePill").innerHTML = `<span></span> ${online ? "LIVE" : "OFFLINE"}`;
  $("sideStatus").textContent = online ? "Broadcast is live" : "Waiting for stream";
  $("sideHint").textContent = online ? "You're connected to the Aloha Social broadcast." : "The broadcast will appear here automatically.";
  if (!online) {
    $("streamPlaceholder").classList.remove("hidden");
    $("streamMessage").textContent = "The stream is offline";
    $("streamHint").textContent = "Check back soon for the next Aloha Social broadcast.";
    $("viewerVideo").classList.add("hidden");
  }
}
function wsUrl(role, token) {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const params = new URLSearchParams({ role });
  if (token) params.set("token", token);
  return `${protocol}//${location.host}/api/ws?${params}`;
}
function connect(role, token) {
  if (state.ws) state.ws.close();
  state.role = role; state.token = token || null;
  const ws = new WebSocket(wsUrl(role, token));
  state.ws = ws;
  ws.addEventListener("open", () => {
    state.reconnectDelay = 1500;
    if (role === "broadcaster") toast("Broadcaster panel connected");
  });
  ws.addEventListener("message", async event => {
    let msg; try { msg = JSON.parse(event.data); } catch { return; }
    await handleMessage(msg);
  });
  ws.addEventListener("close", event => {
    if (state.ws !== ws) return;
    if (role === "broadcaster" && state.token) {
      toast("Stream connection closed. Reconnecting…");
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = setTimeout(() => connect("broadcaster", state.token), state.reconnectDelay);
      state.reconnectDelay = Math.min(state.reconnectDelay * 1.7, 12000);
    } else if (role === "viewer") {
      setLive(false);
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = setTimeout(() => connect("viewer"), 3000);
    }
    if (event.code === 4401) toast("Your broadcaster login expired. Sign in again.");
  });
}
function send(data) {
  if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify(data));
}
function sendSignal(to, signal) { send({ type: "signal", to, signal }); }

async function createHostPeer(viewerId) {
  if (!state.stream || state.peers.has(viewerId)) return;
  const pc = new RTCPeerConnection(rtcConfig);
  state.peers.set(viewerId, pc);
  state.stream.getTracks().forEach(track => pc.addTrack(track, state.stream));
  pc.onicecandidate = event => { if (event.candidate) sendSignal(viewerId, { candidate: event.candidate }); };
  pc.onconnectionstatechange = () => {
    if (["failed", "closed", "disconnected"].includes(pc.connectionState)) {
      pc.close(); state.peers.delete(viewerId);
    }
  };
  try {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    sendSignal(viewerId, { description: pc.localDescription });
  } catch (err) { console.error(err); toast("Could not connect to a viewer."); }
}
async function handleHostSignal(from, signal) {
  let pc = state.peers.get(from);
  if (!pc) {
    pc = new RTCPeerConnection(rtcConfig);
    state.peers.set(from, pc);
    if (state.stream) state.stream.getTracks().forEach(track => pc.addTrack(track, state.stream));
    pc.onicecandidate = event => { if (event.candidate) sendSignal(from, { candidate: event.candidate }); };
  }
  try {
    if (signal.description) {
      await pc.setRemoteDescription(signal.description);
      if (signal.description.type === "answer") return;
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendSignal(from, { description: pc.localDescription });
    } else if (signal.candidate) {
      await pc.addIceCandidate(signal.candidate);
    }
  } catch (err) { console.warn("Host signal error", err); }
}
let viewerPc = null;
async function handleViewerSignal(signal) {
  if (!viewerPc) {
    viewerPc = new RTCPeerConnection(rtcConfig);
    viewerPc.ontrack = event => {
      $("viewerVideo").srcObject = event.streams[0];
      $("viewerVideo").classList.remove("hidden");
      $("streamPlaceholder").classList.add("hidden");
      $("sideStatus").textContent = "Broadcast is live";
    };
    viewerPc.onicecandidate = event => { if (event.candidate) sendSignal(state.hostId, { candidate: event.candidate }); };
    viewerPc.onconnectionstatechange = () => {
      if (["failed", "closed", "disconnected"].includes(viewerPc.connectionState)) {
        $("streamPlaceholder").classList.remove("hidden");
        $("streamMessage").textContent = "Reconnecting to stream";
      }
    };
  }
  try {
    if (signal.description) {
      await viewerPc.setRemoteDescription(signal.description);
      if (signal.description.type === "offer") {
        const answer = await viewerPc.createAnswer();
        await viewerPc.setLocalDescription(answer);
        sendSignal(state.hostId, { description: viewerPc.localDescription });
      }
    } else if (signal.candidate) {
      await viewerPc.addIceCandidate(signal.candidate);
    }
  } catch (err) { console.warn("Viewer signal error", err); }
}

async function handleMessage(msg) {
  switch (msg.type) {
    case "welcome":
      state.id = msg.id;
      setViewerCount(msg.viewerCount || 0);
      if (state.role === "viewer") {
        setLive(!!msg.broadcasterOnline);
        if (!msg.broadcasterOnline) {
          $("streamMessage").textContent = "The stream is offline";
          $("streamHint").textContent = "No broadcaster is live right now.";
        }
      }
      break;
    case "viewer-joined":
      if (state.role === "broadcaster") createHostPeer(msg.viewerId);
      break;
    case "viewer-left":
      if (state.peers.has(msg.viewerId)) { state.peers.get(msg.viewerId).close(); state.peers.delete(msg.viewerId); }
      break;
    case "viewer-count":
      setViewerCount(msg.count || 0);
      break;
    case "broadcaster-status":
      setViewerCount(msg.viewerCount || 0);
      if (state.role === "viewer") setLive(!!msg.online);
      break;
    case "signal":
      if (state.role === "broadcaster") await handleHostSignal(msg.from, msg.signal);
      else { state.hostId = msg.from; await handleViewerSignal(msg.signal); }
      break;
    case "stream-state":
      $("sceneLabel").textContent = msg.state.toUpperCase();
      if (state.role === "viewer" && ["Starting Soon", "Be Right Back", "Stream Ended"].includes(msg.state)) {
        $("streamPlaceholder").classList.remove("hidden");
        $("streamMessage").textContent = msg.state;
        $("streamHint").textContent = msg.state === "Starting Soon" ? "The broadcast will begin shortly." : msg.state === "Be Right Back" ? "We'll be right back." : "Thanks for watching.";
      } else if (state.role === "viewer" && msg.state === "LIVE" && $("viewerVideo").srcObject) {
        $("streamPlaceholder").classList.add("hidden");
      }
      break;
    case "stream-ended":
      if (viewerPc) { viewerPc.close(); viewerPc = null; }
      $("viewerVideo").srcObject = null; setLive(false);
      break;
  }
}

function showLogin(show) { $("loginModal").classList.toggle("hidden", !show); }
$("openLogin").addEventListener("click", () => showLogin(true));
$("closeLogin").addEventListener("click", () => showLogin(false));
$("loginModal").addEventListener("click", e => { if (e.target === $("loginModal")) showLogin(false); });

$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  $("loginError").textContent = "";
  $("loginSubmit").disabled = true;
  $("loginSubmit").textContent = "Checking…";
  try {
    const response = await fetch("/api/auth", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: $("accessCode").value })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Login failed");
    state.token = data.token;
    showLogin(false);
    $("panel").classList.remove("hidden");
    $("panel").scrollIntoView({ behavior: "smooth" });
    connect("broadcaster", state.token);
  } catch (err) {
    $("loginError").textContent = err.message;
  } finally {
    $("loginSubmit").disabled = false;
    $("loginSubmit").innerHTML = 'Continue <span>→</span>';
  }
});

$("startShare").addEventListener("click", async () => {
  if (!state.token) return toast("Sign in to start broadcasting.");
  try {
    // Intentionally no getUserMedia call: this app never requests camera or microphone.
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30, max: 30 } },
      audio: true,
      preferCurrentTab: false,
      selfBrowserSurface: "exclude",
      systemAudio: "include"
    });
    state.stream = stream;
    $("hostPreview").srcObject = stream;
    $("previewStatus").textContent = "Screen sharing is active";
    $("startShare").disabled = true;
    $("stopShare").disabled = false;
    $("panelLive").textContent = "LIVE";
    $("panelLive").classList.add("live");
    $("sceneSelect").value = "LIVE";
    send({ type: "stream-state", state: "LIVE" });
    // Rebuild active peer connections so each viewer receives the new tracks.
    for (const [id, pc] of state.peers) {
      pc.close(); state.peers.delete(id);
      createHostPeer(id);
    }
    stream.getVideoTracks()[0].addEventListener("ended", stopBroadcast);
    toast("Screen share started");
  } catch (err) {
    if (err.name !== "NotAllowedError") toast(err.message || "Could not start screen sharing.");
  }
});
async function stopBroadcast() {
  if (state.stream) state.stream.getTracks().forEach(track => track.stop());
  state.stream = null;
  for (const pc of state.peers.values()) pc.close();
  state.peers.clear();
  $("hostPreview").srcObject = null;
  $("previewStatus").textContent = "Screen sharing has not started";
  $("startShare").disabled = false;
  $("stopShare").disabled = true;
  $("panelLive").textContent = "OFFLINE";
  $("panelLive").classList.remove("live");
  send({ type: "stream-state", state: "Stream Ended" });
  toast("Broadcast ended");
}
$("stopShare").addEventListener("click", stopBroadcast);
$("sceneSelect").addEventListener("change", () => {
  const scene = $("sceneSelect").value;
  state.currentScene = scene;
  send({ type: "stream-state", state: scene });
  $("sceneLabel").textContent = scene.toUpperCase();
  if (scene !== "LIVE") {
    $("panelLive").textContent = scene.toUpperCase();
    $("panelLive").classList.remove("live");
  } else if (state.stream) {
    $("panelLive").textContent = "LIVE";
    $("panelLive").classList.add("live");
  }
});
$("streamTitle").addEventListener("change", () => toast("Stream title saved for this panel session."));
$("logout").addEventListener("click", async () => {
  if (state.stream) await stopBroadcast();
  state.token = null;
  if (state.ws) state.ws.close();
  $("panel").classList.add("hidden");
  toast("Signed out");
  connect("viewer");
});

// Public viewing requires no code.
connect("viewer");