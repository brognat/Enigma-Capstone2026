import Maze from "../rooms/Maze.js";
import ClimateChamber from "../rooms/ClimateChamber.js";
import DemolitionLab from "../rooms/DemolitionLab.js";
import ResonanceLab from "../rooms/ResonanceLab.js";
import RiverCrossing from "../rooms/RiverCrossing.js";
import { mountRoomPage } from "../rooms/RoomPage.js";

const rooms = new Map([
  ["maze", {
    Room: Maze,
    title: "Choose a Path",
    label: "Room of Choices",
    sceneLabel: "3D stone maze room with four exits",
    hud: "Four paths lead out of the maze. Choose wisely.\nRed: W A S D | Blue: Arrow keys",
    shadows: true,
    focusable: true,
  }],
  ["climate", {
    Room: ClimateChamber,
    title: "The Climate Chamber",
    label: "The Climate Chamber",
    sceneLabel: "A sunlit greenhouse with soil planters along its glass walls, grass and trees outside, Victor, a color-changing temperature display, and a stone back building",
    shadows: true,
    statusId: "climate-status",
    status: "Victor is sensitive to the temperature. Keep him within his desired range of 30-36 F!",
  }],
  ["demolition", {
    Room: DemolitionLab,
    title: "Break the Wall",
    label: "Crane room",
    sceneLabel: "Crane room with a wrecking ball and an exit",
    hud: "Use the crane and its wrecking ball to break the wall and reach the exit.\nRed: W A S D | Blue: Arrow keys",
    shadows: true,
    focusable: true,
  }],
  ["resonance", {
    Room: ResonanceLab,
    title: "Sound Shatter",
    label: "Sound Shatter",
    sceneLabel: "Sound Shatter room with a speaker and glass pane",
  }],
  ["river", {
    Room: RiverCrossing,
    title: "Outdoor Room",
    focusable: true,
    label: "Outdoor room with two streams",
    sceneLabel: "Grassy outdoor clearing with two water streams, four slatted wooden docks on round legs, and a stone back wall with a wooden door",
    statusId: "scene-status",
    status: "Loading outdoor room...",
  }],
]);

const roomName = new URLSearchParams(window.location.search).get("room") ?? "maze";
const room = rooms.get(roomName);
const root = document.getElementById("game-root");
const title = document.getElementById("room-title");
const error = document.getElementById("room-error");

if (!room) {
  title.textContent = "Unknown room";
  error.textContent = `Unable to load room "${roomName}". Return home or open the maze.`;
  error.hidden = false;
  document.getElementById("finish-room").href = "./Game.html";
} else {
  document.title = `${room.title} - The Enigma Escape Room`;
  title.textContent = room.title;
  root.setAttribute("aria-label", room.label);
  if (roomName !== "maze") {
    document.getElementById("finish-room").href = "./Game.html";
  }
  if (room.hud) {
    const hud = document.getElementById("hud");
    hud.textContent = room.hud;
    hud.hidden = false;
  }
  if (room.statusId) {
    const status = document.getElementById(room.statusId);
    status.textContent = room.status;
    status.hidden = false;
  }

  try {
    mountRoomPage(room.Room, room.sceneLabel, {
      shadows: room.shadows,
      focusable: room.focusable,
    });
  } catch (cause) {
    console.error(`Unable to start the ${room.title} room.`, cause);
    error.textContent = `Unable to start ${room.title}. Check the browser console for details.`;
    error.hidden = false;
  }
}
