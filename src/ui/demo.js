// Opens any page or HUD state for screenshots: ?shot=stand&ui=picker | lobby | ... or ?shot=race&ui=pause | results | final | finish | wrong | hit | count
const people = (n) => [{ id: 'p1', name: 'Fanie', breed: 'swartberg', ready: true, isBot: false, isHost: true, connected: true, ping: 12 }, { id: 'p2', name: 'Lientjie', breed: 'vaalhen', ready: false, isBot: false, connected: true, ping: 40 }, { id: 'p3', name: 'Thandeka', breed: 'rooinek', ready: true, isBot: false, connected: true, ping: 66 }, ...['Oom Piet', 'Bakkies', 'Tannie Sarie', 'Dirkie', 'Ouma Hettie'].map((name, i) => ({ id: 'b' + i, name, breed: ['bloubul', 'stoffel', 'witveer', 'swartberg', 'vaalhen'][i], ready: true, isBot: true, connected: true, ping: null }))].slice(0, n);
export function demo(api, { Q }) {
  const want = Q.get('ui'), set = api.setState, upd = api.update; let k = 0;
  if (Q.get('shot') === 'stand') { api.setState = (s, d) => { if (want === 'lobby') set('lobby', { room: 'KRBT', track: Q.get('track') || 'karoo', isPublic: false, isHost: true, you: 'p1', players: people(8), laps: 2, botsFill: true, maxPlayers: 8, state: 'lobby', countdown: null, waiting: false }); else set(want && want !== '1' ? want : s, d); if (Q.has('toast')) api.toast('Could not join race KRBT. Check the code and that the server is running.'); }; return; }
  api.update = (dt, f) => {
    if (want === 'wrong' && f.player) { f = { ...f, player: { ...f.player, yaw: f.player.yaw + Math.PI, progress: f.player.progress - k * 0.4 } }; f.racers = f.racers.map((r) => (r.id === f.player.id ? f.player : r)); }
    if (want === 'reach' && f.player) { const a = f.racers.find((r) => r.id !== f.player.id), y = f.player.yaw; a.x = f.player.x + Math.sin(y) * 2; a.z = f.player.z + Math.cos(y) * 2; f.player.cdSlam = 0.55; f.player.stamina = 0.22; f.player.health = 0.5; }
    upd(dt, f); k++;
    if (k === 20) { if (want === 'pause') api.show('pause'); if (want === 'results') { api.hud.hide(); api.show('results'); } }
    if (want === 'final' && k % 60 === 20) api.hud.announce('Final lap', 'One lap to pass them.', 60000);
    if (want === 'finish' && k % 60 === 20) api.hud.announce('2nd', 'Swartberg crossed the line in 3:12.44', 60000);
    if (want === 'hit') { api.hud.el.querySelector('.dust.l').style.opacity = 0.9; }
  };
}
