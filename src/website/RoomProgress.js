const STORAGE_KEY = "enigmaCompletedRooms";
const REQUIRED_ROOMS = ["climate", "demolition", "resonance"];

export function resetRoomProgress(storage) {
  storage.removeItem(STORAGE_KEY);
}

export function completeRoom(storage, room) {
  if (!REQUIRED_ROOMS.includes(room)) return;
  const completed = getCompletedRooms(storage);
  if (!completed.includes(room)) {
    completed.push(room);
    storage.setItem(STORAGE_KEY, JSON.stringify(completed));
  }
}

export function canEnterRoom(storage, room) {
  const completed = getCompletedRooms(storage);
  if (completed.includes(room)) return false;
  return room !== "river" || REQUIRED_ROOMS.every(name => completed.includes(name));
}

export function getCompletedRooms(storage) {
  const value = storage.getItem(STORAGE_KEY);
  if (value === null) return [];
  const completed = JSON.parse(value);
  if (!Array.isArray(completed)) throw new TypeError("Invalid completed room progress.");
  return completed;
}
