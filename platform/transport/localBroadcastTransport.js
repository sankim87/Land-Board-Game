/**
 * Classroom local multi-tab BroadcastChannel transport (zero-server dev/preview).
 */
export class LocalBroadcastTransport {
  constructor(roomCode = 'ATLAS1') {
    this.roomCode = roomCode;
    this.listeners = new Set();
    this.channel = typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel(`color-atlas-${roomCode}`)
      : null;
    if (this.channel) {
      this.channel.onmessage = (ev) => {
        for (const fn of this.listeners) fn(ev.data);
      };
    }
  }

  send(event) {
    const payload = { ...event, roomCode: this.roomCode, ts: Date.now() };
    if (this.channel) this.channel.postMessage(payload);
    for (const fn of this.listeners) fn(payload);
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  close() {
    if (this.channel) this.channel.close();
    this.listeners.clear();
  }
}
