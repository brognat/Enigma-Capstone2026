import * as Three from "three";
import Stats from "three/examples/jsm/libs/stats.module.js";
import PhysicsEngine from "./core/physicsEngine";
import Maze from "../rooms/Maze.js";
import ClimateChamber from "../rooms/ClimateChamber.js";
import DemolitionLab from "../rooms/DemolitionLab.js";
import ResonanceLab from "../rooms/ResonanceLab.js";
import RiverCrossing from "../rooms/RiverCrossing.js";
import { logger } from "../website/Logger.js";

const ROOM_CONFIGS = [
    {
        slug: "maze",
        RoomClass: Maze,
        title: "Choose a Path",
        label: "Room of Choices",
        sceneLabel: "3D stone maze room with four exits",
        hud: "Four paths lead out of the maze. Choose wisely.\nRed: W A S D | Blue: Arrow keys",
        shadows: true,
        focusable: true,
    },
    {
        slug: "climate",
        RoomClass: ClimateChamber,
        title: "The Climate Chamber",
        label: "The Climate Chamber",
        sceneLabel: "A sunlit greenhouse with soil planters along its glass walls, grass and trees outside, Victor, a color-changing temperature display, and a stone back building",
        hud: "Combine different materials to build a shelter around a temperature-sensitive character and protect them from the temperature changes.\nRed: W A S D | Blue: Arrow keys",
        shadows: true,
    },
    {
        slug: "demolition",
        RoomClass: DemolitionLab,
        title: "Break the Wall",
        label: "Crane room",
        sceneLabel: "Crane room with a wrecking ball and an exit",
        hud: "Control a crane and change the wrecking ball material to break through a wall blocking the exit.\nRed: W A S D | Blue: Arrow keys",
        shadows: true,
        focusable: true,
    },
    {
        slug: "resonance",
        RoomClass: ResonanceLab,
        title: "Sound Shatter",
        label: "Sound Shatter",
        sceneLabel: "Sound Shatter room with a speaker and glass pane",
        hud: "Create a tune by mixing different frequencies and amplitudes to shatter a glass barrier blocking the exit.\nRed: W A S D | Blue: Arrow keys",
    },
    {
        slug: "river",
        RoomClass: RiverCrossing,
        title: "Outdoor Room",
        focusable: true,
        label: "Outdoor room with two streams",
        sceneLabel: "Grassy outdoor clearing with two water streams, four slatted wooden docks on round legs, and a stone back wall with a wooden door",
        hud: "Construct and manipulate a raft to transport a fragile artifact across 2 river crossings.\nRed: W A S D | Blue: Arrow keys",
    },
];

const ROOM_KEYBINDS = {
    '1': 'maze',
    '2': 'resonance',
    '3': 'demolition',
    '4': 'climate',
    '5': 'river',
};

const PLAYER_1 = "player1";
const PLAYER_2 = "player2";

/* Entry point for the game */
class GameLoop {
    constructor({ ariaLabel = "The Enigma Escape Room", focusable = true } = {}) {
        // Get the game root to render the game on
        this.root = document.getElementById("game-root");
        if (!this.root) {
            throw new Error("Unable to start the game: #game-root was not found.");
        }

        const width = this.root.clientWidth;
        const height = this.root.clientHeight;

        // Initialize the WebGLRenderer
        this.renderer = new Three.WebGLRenderer({
            antialias: true,
            alpha: true,
        });
        this.renderer.setClearColor(0x000000, 0);
        this.renderer.shadowMap.enabled = true;
        this.renderer.setPixelRatio(window.devicePixelRatio);
        this.renderer.domElement.style.display = "block";
        this.renderer.domElement.style.width = "100%";
        this.renderer.domElement.style.height = "100%";
        this.renderer.setSize(width, height, false);

        // Accessibility & focus setup on the generated canvas
        this.renderer.domElement.setAttribute("role", "img");
        this.renderer.domElement.setAttribute("aria-label", ariaLabel);
        this.renderer.domElement.addEventListener("pointerdown", () => {
            if (this.activeConfig ? this.activeConfig.focusable : focusable) {
                this.renderer.domElement.focus();
            }
        });
        if (focusable) {
            this.renderer.domElement.tabIndex = 0;
        }

        // Inject the canvas as the first child of #game-root so HUD/toolbar overlays sit on top
        this.root.prepend(this.renderer.domElement);

        this.rooms = [];
        this.roomMap = new Map(); // slug -> { room, config }
        this.room = null;
        this.activeConfig = null;
        this.scene = null;
        this.camera = null;
        this.player1 = null;
        this.player2 = null;
        this.physicsEngine = null;
        this.eventQueue = null;
        this.componentMap = new Map();

        // Interaction prompt elements and cached active states
        this.p1InteractEl = document.getElementById("player1-interact");
        this.p2InteractEl = document.getElementById("player2-interact");
        this.p1InteractActive = false;
        this.p2InteractActive = false;

        // Movement inputs
        this.movement1 = { forward: 0, right: 0 };
        this.movement2 = { forward: 0, right: 0 };

        // Time limit for the rooms
        this.time = this.#getRoomTimeLimit();

        // Helpful components
        this.timer = new Three.Timer();
        this.timer.connect(document);
        this.stats = new Stats();
        document.body.appendChild(this.stats.dom);

        // Sync logger clock with Three.Timer and initialize session
        logger.setClock(() => this.timer.getElapsed());
        logger.initSession();

        this.resizeObserver = new ResizeObserver(() => this.onResize());
        this.resizeObserver.observe(this.root);

        // TODO: Remove once Flask is implemented
        const finishEl = document.getElementById("finish-room");
        if (finishEl) {
            finishEl.addEventListener("click", async (event) => {
                event.preventDefault();
                await logger.endSession();
                setTimeout(() => {
                    window.location.assign(finishEl.href);
                }, 3000);
            });
        }

        this.addEventListeners();
        this.loadRooms();
    }

    #syncRoomUI(config) {
        if (!config) return;

        document.title = `${config.title} - The Enigma Escape Room`;
        this.root.setAttribute("aria-label", config.label);
        this.renderer.domElement.setAttribute("aria-label", config.sceneLabel);

        const titleEl = document.getElementById("room-title");
        if (titleEl) {
            titleEl.textContent = config.title;
        }

        const finishEl = document.getElementById("finish-room");
        if (finishEl) {
            finishEl.href = config.slug === "maze" ? "./complete.html" : "./game.html";
        }

        const hudEl = document.getElementById("hud");
        if (hudEl) {
            hudEl.dataset.room = config.slug;
            if (config.hud) {
                hudEl.textContent = config.hud;
                hudEl.hidden = false;
            } else {
                hudEl.textContent = "";
                hudEl.hidden = true;
            }
        }

        for (const id of ["climate-status", "scene-status"]) {
            const el = document.getElementById(id);
            if (el) {
                el.hidden = true;
                el.textContent = "";
            }
        }

        if (config.statusId) {
            const statusEl = document.getElementById(config.statusId);
            if (statusEl) {
                statusEl.textContent = config.status ?? "";
                statusEl.hidden = false;
            }
        }

        const errorEl = document.getElementById("room-error");
        if (errorEl) {
            errorEl.hidden = true;
            errorEl.textContent = "";
        }
    }

    // Updates each player's interact badge whenever their inRange list becomes non-empty or empty
    #syncInteractPrompts() {
        const p1Active = Boolean(this.player1?.getInRange().length);
        if (p1Active !== this.p1InteractActive) {
            this.p1InteractActive = p1Active;
            this.p1InteractEl?.classList.toggle("is-active", p1Active);
        }

        const p2Active = Boolean(this.player2?.getInRange().length);
        if (p2Active !== this.p2InteractActive) {
            this.p2InteractActive = p2Active;
            this.p2InteractEl?.classList.toggle("is-active", p2Active);
        }
    }

    #showRoomError(message) {
        console.error(message);
        const errorEl = document.getElementById("room-error");
        if (errorEl) {
            errorEl.textContent = message;
            errorEl.hidden = false;
        }
    }

    async enableRoomPhysics(room) {
        if (!room || room.physicsEngine || room._initializingPhysics) return;
        room.initializingPhysics = true;

        try {
            const physicsEngine = new PhysicsEngine();
            await physicsEngine.init();

            room.eventQueue = new physicsEngine.RAPIER.EventQueue(true);
            room.enablePhysics(physicsEngine);
        } catch (error) {
            this.#showRoomError(`Failed to initialize physics: ${error.message}`);
        } finally {
            room.initializingPhysics = false;
        }
    }

    // Builds the requested starting room first and instantiates remaining rooms in the background
    async loadRooms() {
        const width = this.root.clientWidth;
        const height = this.root.clientHeight;
        const [initialConfig, ...otherConfigs] = ROOM_CONFIGS;

        try {
            // Create the starting room (Maze) and start rendering right away
            const initialRoom = new initialConfig.RoomClass(width, height);
            this.rooms.push(initialRoom);
            this.roomMap.set(initialConfig.slug, { room: initialRoom, config: initialConfig });

            this.setActiveRoom(initialRoom, initialConfig);
            this.renderer.setAnimationLoop(this.animation.bind(this));

            // Instantiate the other rooms visually (physics stays deferred until activated)
            for (const config of otherConfigs) {
                await new Promise((resolve) => setTimeout(resolve, 0));
                if (this.roomMap.has(config.slug)) continue;

                const room = new config.RoomClass(width, height, this.time);
                this.rooms.push(room);
                this.roomMap.set(config.slug, { room, config });
            }
        } catch (error) {
            this.#showRoomError(`Unable to load room "${initialConfig.slug}": ${error.message}`);
        }
    }

    switchRoom(slugOrIndex) {
        const config =
            typeof slugOrIndex === 'number'
                ? ROOM_CONFIGS[slugOrIndex]
                : ROOM_CONFIGS.find((cfg) => cfg.slug === slugOrIndex);

        if (!config) {
            this.#showRoomError(`Unknown room: "${slugOrIndex}"`);
            return;
        }

        let entry = this.roomMap.get(config.slug);
        if (!entry) {
            const width = this.root.clientWidth;
            const height = this.root.clientHeight;
            const room = new config.RoomClass(width, height);
            this.rooms.push(room);
            entry = { room, config };
            this.roomMap.set(config.slug, entry);
        }

        this.setActiveRoom(entry.room, entry.config);
    }

    addEventListeners() {
        window.addEventListener('keydown', (event) => {
            const tag = event.target?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

            // Room switching keybinds (1-5)
            if (!event.repeat && ROOM_KEYBINDS[event.key]) {
                this.switchRoom(ROOM_KEYBINDS[event.key]);
                return;
            }

            // Movement input for player 1
            if (event.key === 'w') this.movement1.forward = 1;
            if (event.key === 's') this.movement1.forward = - 1;
            if (event.key === 'a') this.movement1.right = - 1;
            if (event.key === 'd') this.movement1.right = 1;


            // Movement input for player 2
            if (event.key === 'ArrowUp') this.movement2.forward = 1;
            if (event.key === 'ArrowDown') this.movement2.forward = - 1;
            if (event.key === 'ArrowLeft') this.movement2.right = - 1;
            if (event.key === 'ArrowRight') this.movement2.right = 1;

            // Interactions input (ignore key-hold repeats)
            if (!event.repeat) {
                // Player 1
                if (event.key === 'e' || event.key === 'E') {
                    this.interact(PLAYER_1, 0);
                }

                // Player 2
                if (event.key === 'm' || event.key === 'M') {
                    this.interact(PLAYER_2, 1);
                }
            }
        });

        window.addEventListener('keyup', (event) => {
            if (event.key === 'w' || event.key === 's') this.movement1.forward = 0;
            if (event.key === 'a' || event.key === 'd') this.movement1.right = 0;
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') this.movement2.forward = 0;
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') this.movement2.right = 0;
        });

        window.addEventListener("resize", this.onResize.bind(this));
    }

    onResize() {
        const width = Math.max(this.root.clientWidth, 1);
        const height = Math.max(this.root.clientHeight, 1);
        this.renderer.setPixelRatio(window.devicePixelRatio);
        this.renderer.setSize(width, height, false);
        if (this.room) {
            this.room.onResize(width, height);
        }
    }

    addToPlayerRange(playerName, interactable) {
        const player = this.componentMap.get(playerName);
        if (player) player.addToRange(interactable);
    }

    removeFromPlayerRange(playerName, interactable) {
        const player = this.componentMap.get(playerName);
        if (player) player.removeFromRange(interactable);
    }

    interact(playerName, actionType) {
        if (!this.room?.interact) return;

        const result = this.room.interact(playerName, actionType);
        if (result?.switchRoom) {
            this.switchRoom(result.switchRoom);
        }
    }

    setActiveRoom(room, config = null) {
        if (this.room) {
            this.room.isActive = false;
        }

        if (!room.physicsEngine) {
            this.enableRoomPhysics(room);
        }

        const resolvedConfig =
            config || ROOM_CONFIGS.find((cfg) => room instanceof cfg.RoomClass) || null;

        const shadowsEnabled = Boolean(resolvedConfig?.shadows);
        if (this.renderer.shadowMap.enabled !== shadowsEnabled) {
            this.renderer.shadowMap.enabled = shadowsEnabled;
            this.renderer.shadowMap.needsUpdate = true;
        }

        if (resolvedConfig?.focusable) {
            this.renderer.domElement.tabIndex = 0;
        } else {
            this.renderer.domElement.removeAttribute("tabIndex");
        }

        room.isActive = true;
        this.room = room;
        this.activeConfig = resolvedConfig;
        // Record room entry and update active room context for both puzzle rooms and maze returns
        if (resolvedConfig?.slug) {
            logger.setCurrentRoom(resolvedConfig.slug);
            logger.logAction("enter_room", "player1", resolvedConfig.slug);
        }
        }
        this.scene = room.getScene();
        this.camera = room.getCamera();

        // Sync incoming room to current game-root size
        room.onResize(
            Math.max(this.root.clientWidth, 1),
            Math.max(this.root.clientHeight, 1),
        );

        const { player1, player2 } = room.getPlayers();
        this.player1 = player1;
        this.player2 = player2;

        this.componentMap.clear();
        if (this.player1) this.componentMap.set(this.player1.name, this.player1);
        if (this.player2) this.componentMap.set(this.player2.name, this.player2);

        this.#syncRoomUI(resolvedConfig);
        this.#syncInteractPrompts();
    }

    #getRoomTimeLimit() {
        const time = sessionStorage.getItem("timeLimit");

        if (!time) {
            console.error("No input recived for time limit. Defaulting to infinity")
            return -1;
        }

        if (time === "infinity") return -1;

        return Number(time);
    }

    animation() {
        this.timer.update();
        this.stats.update();

        if (!this.scene || !this.camera || !this.room) return;

        const delta = this.timer.getDelta();
        const elapsed = this.timer.getElapsed();

        // Step ONLY the active room's dedicated physics world
        const activePhysics = this.room.physicsEngine;
        const activeQueue = this.room.eventQueue;

        if (activePhysics && activeQueue) {
            if (this.player1 && this.player2) {
                this.room.movePlayers(delta, {
                    movement1: this.movement1,
                    movement2: this.movement2,
                });
            }

            activePhysics.world.step(activeQueue);

            activeQueue.drainCollisionEvents((handle1, handle2, started) => {
                const data1 = activePhysics.world.getCollider(handle1)?.userData;
                const data2 = activePhysics.world.getCollider(handle2)?.userData;
                if (!data1?.name || !data2?.name) return;

                const isFirst = data1.name.includes("player");
                const player = isFirst ? data1.name : data2.name;
                const interactable = !isFirst ? data1.name : data2.name;

                if (started) {
                    this.addToPlayerRange(player, interactable);
                } else {
                    this.removeFromPlayerRange(player, interactable);
                }
            });
        }

        // Animate and allow rooms to trigger a room transition during their per-frame update
        const result = this.room.animate(elapsed, delta, {
            movement1: this.movement1,
            movement2: this.movement2,
        });
        if (result?.switchRoom) {
            this.switchRoom(result.switchRoom);
        }

        this.#syncInteractPrompts();

        this.renderer.render(this.scene, this.camera);
    }
}

// Game entry
export const gameLoop = new GameLoop();