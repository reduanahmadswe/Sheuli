import { io } from 'socket.io-client';

let socket = null;

export function getSocket() {
  if (!socket) {
    socket = io({
      withCredentials: true,
      autoConnect: true,
      transports: ['websocket', 'polling']
    });
  }
  return socket;
}

// The connection belongs to whoever was logged in when it opened, so it must be
// dropped whenever the account changes.
export function closeSocket() {
  socket?.disconnect();
  socket = null;
}

export default getSocket;
