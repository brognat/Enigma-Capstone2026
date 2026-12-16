import * as THREE from 'three';
import Player from "../game/core/Player.js";
import PlayerController from "../game/core/PlayerController.js";
import BaseRoom from "./BaseRoom.js";
import { addResonanceLabObjects } from "./ResonanceLabObjects.js";
import { logger } from "../website/Logger.js";

const ROOM_W = 20;
const ROOM_D = 16;
const WALL_H = 5;
const HALL_W = 4;
const HALL_H = 4;
const HALL_LEN = 14;
const BACK_Z = -ROOM_D / 2;
const EXIT_DOOR_Z = -11;
const EXIT_DOOR_W = 3;
const EXIT_DOOR_H = 3.65;
const EXIT_GUIDE_DEPTH = 5;
const DOOR_COOP_WINDOW_SEC = 2;
const DOOR_OPEN_DURATION_SEC = 5;
const STATION_IDS = new Set(["water-tube", "tuning-string"]);
const PAD_IDS = new Set(["play-pad-left", "play-pad-right"]);
const PLAY_COOP_WINDOW_SEC = 2;
const PLAY_PULSE_DURATION_SEC = 3;
const WATER_CHANGE_SPEED = 0.18;
const TUNER_CHANGE_SPEED = 0.12;
const VALVE_SPIN_SPEED = 4.5;
const GLASS_FREQUENCY = 440;
const TARGET_DB = 78;
const MIN_FREQUENCY = 230;
const MAX_FREQUENCY = 530;
const FREQUENCY_TOLERANCE_HZ = 5;
const AMPLITUDE_TOLERANCE_DB = 4;
const VIBRATION_TOLERANCE_HZ = 20;
const VIBRATION_TOLERANCE_DB = 15;
const GLASS_Q = 120;
const MIN_TANK_DB = 33;
const MAX_TANK_DB = 83;
const GLASS_BASE_COLOR = new THREE.Color(0xa8eaff);
const GLASS_DARK_COLOR = new THREE.Color(0x164a66);
const GLASS_LIGHT_COLOR = new THREE.Color(0xffffff);
const GLASS_BASE_OPACITY = 0.24;

const v = (x, y, z) => new THREE.Vector3(x, y, z);


class ResonanceLab extends BaseRoom {
    constructor(canvasWidth, canvasHeight, timeLimitMinutes = -1) {
        super(canvasWidth, canvasHeight);
        this.speakerBodyMaterial = null;
        this.speakerConeMaterial = null;
        this.waterLevel = 0.5;
        this.tunerPosition = 0.5;
        this.currentTime = 0;
        this.roomStartTime = null;
        this.playing = false;
        this.playEndTime = 0;
        this.lockedStations = {
            player1: null,
            player2: null,
        };
        this.padInteractions = {
            player1: null,
            player2: null,
        };
        this.glassStrain = 0;
        this.glassBroken = false;
        this.doorOpen = false;
        this.completed = false;
        this.timedOut = false;
        this.setTimeLimit(timeLimitMinutes);
        this.outputAnalyzer = null;
        this.glassAnalyzer = null;
        this.exitDoor = null;
        this.build();
    }

    // Configures the room time limit from a setup value in minutes (-1 disables the timer)
    setTimeLimit(minutes) {
        this.roomTimeLimitMinutes = minutes;
        this.roomStartTime = null;
        if (minutes === -1 || minutes == null || !Number.isFinite(minutes)) {
            this.roomTimeLimitSec = Infinity;
        } else {
            this.roomTimeLimitSec = Math.max(0, minutes * 60);
        }
    }

    // Constructs the room architecture, lab objects, interactable hitboxes, and players
    build() {
        this.#setUpCameraAndLights();
        this.#setUpFloorAndWalls();
        this.#setUpGlassPane();
        this.#setUpSpeaker();
        this.#setUpAnalyzers();
        this.objects = addResonanceLabObjects(this.scene);
        this.exitDoorPosition = this.objects.exit.localToWorld(v(1.5, 0, 0));
        this.#setUpInteractableObjects();
        this.#setUpExitDoorway();
        this.setUpPlayers();
        this.loadStoneTextures();
    }

    #setUpCameraAndLights() {
        // Fixed camera at the front of the room, tilted slightly downward.
        this.camera.fov = 55;
        this.camera.far = 200;
        this.camera.position.set(0, 11, ROOM_D / 2 + 9);
        this.camera.lookAt(0, 0, -2);

        this.scene.add(new THREE.AmbientLight(0xffffff, 0.45));
        const sun = new THREE.DirectionalLight(0xffffff, 1.2);
        sun.position.set(6, 14, 10);
        this.scene.add(sun);
        for (const x of [-2.75, 2.75]) {
            const roomLight = new THREE.PointLight(0xffdfb5, 32, 9);
            roomLight.position.set(x, 3.6, 0);
            this.scene.add(roomLight);
        }
        const hallLight = new THREE.PointLight(0xffcc88, 30, 20);
        hallLight.position.set(0, 3, BACK_Z - HALL_LEN + 2);
        this.scene.add(hallLight);
    }

    #setUpFloorAndWalls() {
        // Room floor and walls (front wall omitted so the camera can see in).
        this.#plane(ROOM_W, ROOM_D, v(0, 0, 0), 0, -Math.PI / 2, "floor");
        this.#plane(ROOM_D, WALL_H, v(-ROOM_W / 2, WALL_H / 2, 0), Math.PI / 2);
        this.#plane(ROOM_D, WALL_H, v(ROOM_W / 2, WALL_H / 2, 0), -Math.PI / 2);

        // Back wall split around the hallway opening.
        const sideW = (ROOM_W - HALL_W) / 2;
        this.#plane(sideW, WALL_H, v(-(HALL_W / 2 + sideW / 2), WALL_H / 2, BACK_Z));
        this.#plane(sideW, WALL_H, v(HALL_W / 2 + sideW / 2, WALL_H / 2, BACK_Z));
        this.#plane(HALL_W, WALL_H - HALL_H, v(0, HALL_H + (WALL_H - HALL_H) / 2, BACK_Z));

        // The hallway has no ceiling so the camera can see inside.
        const hallMidZ = BACK_Z - HALL_LEN / 2;
        this.#plane(HALL_W, HALL_LEN, v(0, 0, hallMidZ), 0, -Math.PI / 2, "floor");
        this.#plane(HALL_LEN, HALL_H, v(-HALL_W / 2, HALL_H / 2, hallMidZ), Math.PI / 2);
        this.#plane(HALL_LEN, HALL_H, v(HALL_W / 2, HALL_H / 2, hallMidZ), -Math.PI / 2);
        this.#plane(HALL_W, HALL_H, v(0, HALL_H / 2, BACK_Z - HALL_LEN));

        // Front camera-side boundary
        this.addStaticBoxCollider(ROOM_W, WALL_H, 0.3, v(0, WALL_H / 2, ROOM_D / 2), 0, "front-wall-collider");
    }

    // Registers solid interactables for the stations and walkable sensor zones for the floor play pads
    #setUpInteractableObjects() {
        if (this.objects?.waterTubeHitbox) {
            this.registerInteractable(this.objects.waterTubeHitbox, "water-tube");
        }
        if (this.objects?.stringHitbox) {
            this.registerInteractable(this.objects.stringHitbox, "tuning-string");
        }

        const padConfigs = [
            { x: -8.5, z: 6.5, name: "play-pad-left" },
            { x: 8.5, z: 6.5, name: "play-pad-right" },
        ];

        for (const { x, z, name } of padConfigs) {
            const hitbox = new THREE.Mesh(
                new THREE.BoxGeometry(1.7, 1, 1.7),
                new THREE.MeshBasicMaterial({ visible: false }),
            );
            hitbox.name = name;
            hitbox.position.set(x, 0.5, z);
            this.scene.add(hitbox);
            this.registerInteractable(hitbox, name, true);
        }
    }

    // Builds the hallway exit doorway frame, interactable door backing, and side/rear guide colliders
    #setUpExitDoorway() {
        const jambW = (HALL_W - EXIT_DOOR_W) / 2;
        this.#plane(jambW, HALL_H, v(-(EXIT_DOOR_W / 2 + jambW / 2), HALL_H / 2, EXIT_DOOR_Z));
        this.#plane(jambW, HALL_H, v(EXIT_DOOR_W / 2 + jambW / 2, HALL_H / 2, EXIT_DOOR_Z));
        this.#plane(
            EXIT_DOOR_W,
            HALL_H - EXIT_DOOR_H,
            v(0, EXIT_DOOR_H + (HALL_H - EXIT_DOOR_H) / 2, EXIT_DOOR_Z),
        );

        const doorBacking = new THREE.Mesh(
            new THREE.BoxGeometry(EXIT_DOOR_W, EXIT_DOOR_H, 0.4),
            new THREE.MeshBasicMaterial({ visible: false }),
        );
        doorBacking.name = "exit-door-backing";
        doorBacking.position.set(0, EXIT_DOOR_H / 2, EXIT_DOOR_Z);
        this.scene.add(doorBacking);
        this.registerInteractable(doorBacking, "door-exit");

        // Side and rear guide colliders keep players inside the exit lane once the door swings open
        this.addStaticBoxCollider(0.3, HALL_H, EXIT_GUIDE_DEPTH, v(-EXIT_DOOR_W / 2 - 0.15, HALL_H / 2, EXIT_DOOR_Z - EXIT_GUIDE_DEPTH / 2));
        this.addStaticBoxCollider(0.3, HALL_H, EXIT_GUIDE_DEPTH, v(EXIT_DOOR_W / 2 + 0.15, HALL_H / 2, EXIT_DOOR_Z - EXIT_GUIDE_DEPTH / 2));
        this.addStaticBoxCollider(EXIT_DOOR_W, HALL_H, 0.4, v(0, HALL_H / 2, EXIT_DOOR_Z - EXIT_GUIDE_DEPTH));

        this.exitDoor = {
            x: 0,
            z: EXIT_DOOR_Z,
            width: EXIT_DOOR_W,
            height: EXIT_DOOR_H,
            panel: this.objects.exit,
            backing: doorBacking,
            open: false,
            closeAtTime: 0,
            used: false,
            interactions: {
                player1: null,
                player2: null,
            },
        };
    }

    #setUpGlassPane() {
        const glassMaterial = new THREE.MeshPhysicalMaterial({
            color: 0xa8eaff,
            transparent: true,
            opacity: 0.24,
            roughness: 0.08,
            side: THREE.DoubleSide,
            depthWrite: false,
        });
        const glassPane = new THREE.Mesh(
            new THREE.PlaneGeometry(HALL_W, HALL_H),
            glassMaterial,
        );
        glassPane.position.set(0, HALL_H / 2, BACK_Z - 0.12);
        this.glassPane = glassPane;
        this.scene.add(glassPane);

        // Backing collider registered via BaseRoom so its Rapier handle is stored on userData.collider
        const glassBacking = new THREE.Mesh(
            new THREE.BoxGeometry(HALL_W, HALL_H, 0.24),
            new THREE.MeshBasicMaterial({ visible: false }),
        );
        glassBacking.name = "glass-barrier-collider";
        glassBacking.position.set(0, HALL_H / 2, BACK_Z - 0.12);
        this.scene.add(glassBacking);
        this.glassBacking = glassBacking;
        this.registerInteractable(glassBacking, "glass-barrier");
    }

    #setUpSpeaker() {
        this.speakerBodyMaterial = new THREE.MeshStandardMaterial({
            color: 0x252a30,
            metalness: 0.55,
            roughness: 0.4,
        });
        this.speakerConeMaterial = new THREE.MeshStandardMaterial({
            color: 0x68717a,
            metalness: 0.25,
            roughness: 0.65,
            side: THREE.DoubleSide,
        });
        const speakerBody = new THREE.Mesh(
            new THREE.BoxGeometry(1.8, 0.3, 1.8),
            this.speakerBodyMaterial,
        );
        speakerBody.position.set(0, 0.15, 0);
        speakerBody.userData.physics = { mass: 0, restitution: 0 };
        this.scene.add(speakerBody);

        this.speakerCone = new THREE.Mesh(
            new THREE.CylinderGeometry(0.16, 0.68, 0.2, 48, 1, true),
            this.speakerConeMaterial,
        );
        this.speakerCone.position.set(0, 0.39, 0);
        this.scene.add(this.speakerCone);

        this.speakerCap = new THREE.Mesh(
            new THREE.SphereGeometry(0.17, 24, 12),
            this.speakerBodyMaterial,
        );
        this.speakerCap.scale.y = 0.45;
        this.speakerCap.position.set(0, 0.49, 0);
        this.scene.add(this.speakerCap);

        const speakerRim = new THREE.Mesh(
            new THREE.TorusGeometry(0.7, 0.045, 12, 48),
            this.speakerBodyMaterial,
        );
        speakerRim.rotation.x = Math.PI / 2;
        speakerRim.position.set(0, 0.3, 0);
        this.scene.add(speakerRim);
    }

    // Creates the left Hz/dB analyzer and right glass-response analyzer on the back wall
    #setUpAnalyzers() {
        this.outputAnalyzer = this.#createAnalyzerScreen(-6, "output-analyzer");
        this.glassAnalyzer = this.#createAnalyzerScreen(6, "glass-response-analyzer");
        this.#updateAnalyzers();
    }

    #createAnalyzerScreen(x, name) {
        const canvas = document.createElement("canvas");
        canvas.width = 512;
        canvas.height = 368;
        const context = canvas.getContext("2d");
        if (!context) throw new Error(`Unable to create ${name}.`);

        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(3.2, 2.3),
            new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
        );
        mesh.name = name;
        mesh.position.set(x, 2.35, BACK_Z + 0.01);
        this.scene.add(mesh);

        return { context, texture, mesh, lastKey: null };
    }

    // Evaluates the current qualitative glass behavior for the glass response display
    #getGlassResponseStatus() {
        if (this.glassBroken) {
            return {
                label: "SHATTERED",
                detail: "BARRIER BROKEN",
                color: "#55ff99",
            };
        }
        if (!this.playing) {
            return {
                label: "IDLE",
                detail: "AWAITING PULSE",
                color: "#88b8d0",
            };
        }

        const freqDiff = Math.abs(this.frequency - GLASS_FREQUENCY);
        const dbDiff = Math.abs(this.soundPressureLevel - TARGET_DB);
        const inFractureFreq = freqDiff <= FREQUENCY_TOLERANCE_HZ;
        const inFractureDb = dbDiff <= AMPLITUDE_TOLERANCE_DB;
        const inVibrationFreq = freqDiff <= VIBRATION_TOLERANCE_HZ;
        const inVibrationDb = dbDiff <= VIBRATION_TOLERANCE_DB;

        if (inFractureFreq && inFractureDb) {
            return {
                label: "CRITICAL",
                detail: "RESONANCE LOCK",
                color: "#ff5566",
            };
        }
        if (inVibrationFreq && inVibrationDb) {
            return {
                label: "VIBRATING",
                detail: "NEAR RESONANCE",
                color: "#ffc66d",
            };
        }
        if (inVibrationFreq) {
            return {
                label: "WEAK HUM",
                detail: "LITTLE RESONANCE",
                color: "#55e6ff",
            };
        }
        if (inVibrationDb) {
            return {
                label: "DAMPENED",
                detail: "LITTLE RESONANCE",
                color: "#55e6ff",
            };
        }
        return {
            label: "MINIMAL",
            detail: "NO RESONANCE",
            color: "#88b8d0",
        };
    }

    // Redraws either back-wall analyzer screen only when its displayed state changes
    #updateAnalyzers() {
        if (this.outputAnalyzer) {
            const hzText = `${this.frequency} Hz`;
            const dbText = `${this.soundPressureLevel.toFixed(1)} dB`;
            const outputKey = `${hzText}|${dbText}`;
            if (this.outputAnalyzer.lastKey !== outputKey) {
                this.outputAnalyzer.lastKey = outputKey;
                this.#drawOutputAnalyzer(this.outputAnalyzer.context, hzText, dbText);
                this.outputAnalyzer.texture.needsUpdate = true;
            }
        }

        if (this.glassAnalyzer) {
            const status = this.#getGlassResponseStatus();
            const strainPct = this.glassBroken ? 100 : Math.min(100, Math.round(this.glassStrain * 100));
            const glassKey = `${status.label}|${status.detail}|${strainPct}`;
            if (this.glassAnalyzer.lastKey !== glassKey) {
                this.glassAnalyzer.lastKey = glassKey;
                this.#drawGlassAnalyzer(this.glassAnalyzer.context, status, strainPct);
                this.glassAnalyzer.texture.needsUpdate = true;
            }
        }
    }

    #drawScreenFrame(context, title) {
        const { width, height } = context.canvas;
        context.fillStyle = "#06101a";
        context.fillRect(0, 0, width, height);

        context.strokeStyle = "rgba(110, 180, 210, 0.35)";
        context.lineWidth = 4;
        context.strokeRect(8, 8, width - 16, height - 16);

        context.fillStyle = "#9ec5d8";
        context.font = "bold 48px monospace";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(title, width / 2, 42);

        context.strokeStyle = "rgba(110, 180, 210, 0.25)";
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(24, 72);
        context.lineTo(width - 24, 72);
        context.stroke();
    }

    // Renders current Hz and dB readouts on the signal output analyzer
    #drawOutputAnalyzer(context, hzText, dbText) {
        const { width } = context.canvas;
        context.font = "bold 66px monospace";
        this.#drawScreenFrame(context, "SIGNAL OUTPUT");

        context.textAlign = "center";
        context.textBaseline = "middle";

        context.fillStyle = "#ffc66d";
        context.font = "bold 66px monospace";
        context.fillText(hzText, width / 2, 162);

        context.strokeStyle = "rgba(110, 180, 210, 0.2)";
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(36, 214);
        context.lineTo(width - 36, 214);
        context.stroke();

        context.fillStyle = "#55e6ff";
        context.font = "bold 66px monospace";
        context.fillText(dbText, width / 2, 304);
    }

    // Renders the glass reaction state and strain bar on the glass response analyzer
    #drawGlassAnalyzer(context, status, strainPct) {
        const { width } = context.canvas;
        this.#drawScreenFrame(context, "GLASS RESPONSE");

        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillStyle = status.color;
        context.font = "bold 72px monospace";
        context.fillText(status.label, width / 2, 152);

        context.fillStyle = "#cde6f5";
        context.font = "bold 42px monospace";
        context.fillText(status.detail, width / 2, 214);

        const barX = 40;
        const barY = 284;
        const barW = width - 80;
        const barH = 34;

        context.font = "bold 22px monospace";
        context.fillStyle = "#88b8d0";
        context.textAlign = "left";
        context.fillText("STRAIN", barX, 262);
        context.textAlign = "right";
        context.fillText(`${strainPct}%`, barX + barW, 262);

        context.fillStyle = "#0d2233";
        context.fillRect(barX, barY, barW, barH);
        context.fillStyle = status.color;
        context.fillRect(barX, barY, (barW * strainPct) / 100, barH);
        context.strokeStyle = "rgba(110, 180, 210, 0.35)";
        context.lineWidth = 2;
        context.strokeRect(barX, barY, barW, barH);
    }

    #plane(w, h, pos, rotY = 0, rotX = 0, type = "wall") {
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(w, h),
            this.createStoneMaterial(w, h, type),
        );
        mesh.position.copy(pos);
        mesh.rotation.set(rotX, rotY, 0);
        mesh.userData.physics = { mass: 0, restitution: 0 };
        this.scene.add(mesh);
    }

    setUpPlayers() {
        const geometry = new THREE.CapsuleGeometry(0.3, 1, 8, 8);
        geometry.computeBoundingBox();
        const spawnHeight = -geometry.boundingBox.min.y + 0.1;
        const materialR = new THREE.MeshStandardMaterial({ color: 0xff0000 });
        const materialB = new THREE.MeshStandardMaterial({ color: 0x0000ff });

        const mesh1 = new THREE.Mesh(geometry, materialR);
        mesh1.castShadow = true;
        mesh1.position.set(-5, spawnHeight, 7);
        this.scene.add(mesh1);

        const mesh2 = new THREE.Mesh(geometry, materialB);
        mesh2.castShadow = true;
        mesh2.position.set(5, spawnHeight, 7);
        this.scene.add(mesh2);

        this.setPlayer1(Player.withModel(mesh1, "player1", 0xd93645));
        this.setPlayer2(Player.withModel(mesh2, "player2", 0x287bd1));
    }

    // Attaches Rapier physics bodies, character controller, and interactables
    enablePhysics(physicsEngine) {
        this.physicsEngine = physicsEngine;
        this.physicsEngine.addScene(this.scene);

        this.player1.enablePhysics(this.physicsEngine);
        this.player2.enablePhysics(this.physicsEngine);

        this.controller = new PlayerController(this.physicsEngine);
        this.controller.acticateImpulsesToDynamicBodies(3);

        this.initInteractables();
    }

    // Determines whether a player has stepped across the doorway plane into the exit
    #isPlayerPastDoor(player, door) {
        if (!player?.mesh) return false;
        const { x, z } = player.mesh.position;
        return z <= door.z && Math.abs(x - door.x) <= HALL_W * 1.5;
    }

    // Checks whether the player's interaction sensor box overlaps the door backing collider
    #isPlayerInDoorRange(player, door) {
        if (!player?.mesh) return false;

        // Player.zone includes the player's collider half-extents plus its sensor padding
        const zoneHalf = player.zone?.halfExtents?.();
        const doorHalf = door.backing?.userData?.collider?.halfExtents?.();

        if (!zoneHalf || !doorHalf) return false;

        const { x, z } = player.mesh.position;
        return (
            Math.abs(x - door.x) <= doorHalf.x + zoneHalf.x &&
            Math.abs(z - door.z) <= doorHalf.z + zoneHalf.z
        );
    }

    // Keeps both the Three.js mesh and Rapier kinematic body aligned when repositioning a player
    #movePlayerTo(player, x, z) {
        if (!player?.mesh) return;
        player.mesh.position.set(x, player.mesh.position.y, z);
        if (player.body) {
            player.body.setTranslation(player.mesh.position, true);
            player.body.setNextKinematicTranslation(player.mesh.position);
        }
    }

    // Releases a player from their active station and logs the configured frequency or decibel value
    #releaseStationLock(playerName) {
        const station = this.lockedStations[playerName];
        if (!station) return;

        this.lockedStations[playerName] = null;
        if (station === "water-tube") {
            logger.logAction(`water_tube_set_${this.soundPressureLevel.toFixed(1)}_db`, playerName);
        } else if (station === "tuning-string") {
            logger.logAction(`tuning_string_set_${this.frequency}_hz`, playerName);
        }
    }

    // Handles station lock-in toggles, simultaneous co-op play pad pulses, and co-op exit door opening
    interact(playerName, actionType) {
        const isValidAction =
            (playerName === "player1" && actionType === 0) ||
            (playerName === "player2" && actionType === 1);
        if (!isValidAction) return null;

        // Release the player from their active station and log the value they set
        if (this.lockedStations[playerName]) {
            this.#releaseStationLock(playerName);
            return null;
        }

        const player = playerName === "player1" ? this.player1 : this.player2;
        const otherPlayer = playerName === "player1" ? "player2" : "player1";
        const inRange = player?.getInRange() ?? [];

        // Lock into an adjustment station if it is in range, unoccupied, and no sound pulse is active
        const station = inRange.find((name) => STATION_IDS.has(name));
        if (station) {
            const stationKey = station.replace("-", "_");
            if (this.playing) {
                logger.logAction(`${stationKey}_locked_during_playback`, playerName);
                return null;
            }
            if (this.lockedStations[otherPlayer] === station) {
                logger.logAction(`${stationKey}_occupied`, playerName);
                return null;
            }
            this.lockedStations[playerName] = station;
            logger.logAction(`${stationKey}_interact`, playerName);
            return null;
        }

        // Trigger a timed speaker pulse when both players interact on opposite floor pads together
        const pad = inRange.find((name) => PAD_IDS.has(name));
        if (pad) {
            const padKey = pad.replaceAll("-", "_");
            logger.logAction(`${padKey}_interact`, playerName);
            if (this.playing) return null;

            this.padInteractions[playerName] = { pad, time: this.currentTime };

            const p1Press = this.padInteractions.player1;
            const p2Press = this.padInteractions.player2;

            if (
                p1Press &&
                p2Press &&
                p1Press.pad !== p2Press.pad &&
                Math.abs(p1Press.time - p2Press.time) <= PLAY_COOP_WINDOW_SEC &&
                this.player1?.getInRange().includes(p1Press.pad) &&
                this.player2?.getInRange().includes(p2Press.pad)
            ) {
                this.padInteractions.player1 = null;
                this.padInteractions.player2 = null;
                this.#releaseStationLock("player1");
                this.#releaseStationLock("player2");
                this.playing = true;
                this.playEndTime = this.currentTime + PLAY_PULSE_DURATION_SEC;
                logger.logAction(`play_button_activated_${this.frequency}_hz_${this.soundPressureLevel.toFixed(1)}_db`, playerName);
            }
            return null;
        }

        // Log and handle exit door interactions once the player reaches the hallway exit
        if (inRange.includes("door-exit") && this.exitDoor) {
            logger.logAction("door_interact_exit", playerName);

            // Ignore presses until the glass is shattered or while the door is already open/used
            if (!this.glassBroken || this.exitDoor.used || this.exitDoor.open) {
                return null;
            }

            this.exitDoor.interactions[playerName] = this.currentTime;

            const { player1: p1Time, player2: p2Time } = this.exitDoor.interactions;

            // Unlock and open the door for DOOR_OPEN_DURATION_SEC once both players interact within the co-op window
            if (
                p1Time !== null &&
                p2Time !== null &&
                Math.abs(p1Time - p2Time) <= DOOR_COOP_WINDOW_SEC &&
                this.player1?.getInRange().includes("door-exit") &&
                this.player2?.getInRange().includes("door-exit")
            ) {
                this.exitDoor.interactions.player1 = null;
                this.exitDoor.interactions.player2 = null;

                this.exitDoor.open = true;
                this.doorOpen = true;
                this.exitDoor.closeAtTime = this.currentTime + DOOR_OPEN_DURATION_SEC;
                // Disable the solid backing collider so players can walk through the doorway while open
                this.exitDoor.backing?.userData?.collider?.setEnabled(false);

                logger.logAction("door_unlocked_exit", playerName);
            }
        }

        return null;
    }

    // Swings the open exit door, completes the room when both players pass, or nudges a lone player back on timeout
    #doorIsOpen(door, elapsedTime, deltaTime) {
        // Swing the door panel open to 90 degrees
        door.panel.rotation.y = Math.min(
            Math.PI / 2,
            door.panel.rotation.y + deltaTime * 2,
        );

        // Complete the room and return to the maze once both players cross the open doorway
        if (
            this.#isPlayerPastDoor(this.player1, door) &&
            this.#isPlayerPastDoor(this.player2, door)
        ) {
            door.used = true;
            this.completed = true;

            // Seal the door behind the players
            door.open = false;
            this.doorOpen = false;
            door.closeAtTime = 0;
            door.panel.rotation.y = 0;
            door.backing?.userData?.collider?.setEnabled(true);

            this.player1.removeFromRange("door-exit");
            this.player2.removeFromRange("door-exit");

            // Stage both players in the hallway just outside the exit door
            this.#movePlayerTo(this.player1, this.player1.mesh.position.x, door.z + 3);
            this.#movePlayerTo(this.player2, this.player2.mesh.position.x, door.z + 3);

            return { switchRoom: "maze" };
        }

        // Close the door and restore collision once the open window expires
        if (elapsedTime >= door.closeAtTime) {
            door.open = false;
            this.doorOpen = false;
            door.closeAtTime = 0;
            door.backing?.userData?.collider?.setEnabled(true);

            for (const player of [this.player1, this.player2]) {
                // Return any single player who stepped past the threshold back into the hallway before re-locking
                if (
                    player?.mesh &&
                    Math.abs(player.mesh.position.x - door.x) <= HALL_W * 1.5 &&
                    player.mesh.position.z <= door.z + 0.35
                ) {
                    this.#movePlayerTo(player, player.mesh.position.x, door.z + 3);
                }

                // Restore door range for players still standing at the doorway after re-lock
                if (this.#isPlayerInDoorRange(player, door) && !player.getInRange().includes("door-exit")) {
                    player.addToRange("door-exit");
                }
            }
        }

        return null;
    }

    // Freezes movement for any player locked into a station while allowing unlocked players to walk
    movePlayers(deltaTime, movements) {
        super.movePlayers(deltaTime, {
            movement1: this.lockedStations.player1 ? { forward: 0, right: 0 } : movements.movement1,
            movement2: this.lockedStations.player2 ? { forward: 0, right: 0 } : movements.movement2,
        });
    }

    // Routes directional inputs from locked-in players to adjust water amplitude or string frequency while idle
    #updateStationControls(deltaTime, inputs) {
        if (!inputs || this.playing) return;

        const playerInputs = {
            player1: inputs.movement1,
            player2: inputs.movement2,
        };

        for (const [playerName, station] of Object.entries(this.lockedStations)) {
            const movement = playerInputs[playerName];
            if (!station || !movement) continue;

            if (station === "water-tube" && movement.forward !== 0) {
                const prevWaterLevel = this.waterLevel;
                this.waterLevel = THREE.MathUtils.clamp(
                    this.waterLevel + movement.forward * WATER_CHANGE_SPEED * deltaTime,
                    0,
                    1,
                );
                const [fillValve, drainValve] = this.objects.valves ?? [];
                if (this.waterLevel > prevWaterLevel && fillValve) {
                    fillValve.rotation.z -= VALVE_SPIN_SPEED * deltaTime;
                } else if (this.waterLevel < prevWaterLevel && drainValve) {
                    drainValve.rotation.z += VALVE_SPIN_SPEED * deltaTime;
                }
            } else if (station === "tuning-string" && movement.right !== 0) {
                this.tunerPosition = THREE.MathUtils.clamp(
                    this.tunerPosition + movement.right * TUNER_CHANGE_SPEED * deltaTime,
                    0,
                    1,
                );
            }
        }
    }

    // Checks the timed playback pulse against the animate clock, animates pad buttons, and reports when a cycle ends
    #updatePlayback(elapsedTime) {
        let cycleEnded = false;
        if (this.playing && elapsedTime >= this.playEndTime) {
            this.playing = false;
            this.playEndTime = 0;
            cycleEnded = true;
        }

        const buttonOffsetY = this.playing ? -0.04 : 0;
        for (const { button } of this.objects.pads ?? []) {
            button.position.y = buttonOffsetY;
        }

        return cycleEnded;
    }

    // Checks the room time limit against the animate clock and sends players back to the maze if time expires
    #updateRoomTimer(elapsedTime) {
        if (this.completed || this.timedOut || !Number.isFinite(this.roomTimeLimitSec)) {
            return null;
        }

        if (elapsedTime - this.roomStartTime < this.roomTimeLimitSec) return null;

        this.timedOut = true;
        this.playing = false;
        this.playEndTime = 0;
        this.lockedStations.player1 = null;
        this.lockedStations.player2 = null;

        return { switchRoom: "maze" };
    }

    // Computes the current string frequency in 1 Hz steps across the calibrated range
    get frequency() {
        return Math.round(
            MIN_FREQUENCY + this.tunerPosition * (MAX_FREQUENCY - MIN_FREQUENCY),
        );
    }

    // Computes the current sound pressure level in decibels from the water column height
    get soundPressureLevel() {
        return MIN_TANK_DB + this.waterLevel * (MAX_TANK_DB - MIN_TANK_DB);
    }

    // Evaluates closeness to both target frequency and target decibels for glass pulsing, shimmer, and end-of-cycle fracture
    #updateGlass(elapsedTime, deltaTime, cycleEnded) {
        if (this.glassBroken) return;

        // Measure how far current frequency and amplitude are from the glass's resonant sweet spot
        const freqDiff = Math.abs(this.frequency - GLASS_FREQUENCY);
        const dbDiff = Math.abs(this.soundPressureLevel - TARGET_DB);

        // Check whether both values fall inside the bounds required to shatter the glass
        const inFractureFreq = freqDiff <= FREQUENCY_TOLERANCE_HZ;
        const inFractureDb = Number.isFinite(dbDiff) && dbDiff <= AMPLITUDE_TOLERANCE_DB;
        const canBreak = inFractureFreq && inFractureDb;

        // Require both frequency and amplitude to be close to their targets to trigger strong vibration
        const inVibrationFreq = freqDiff <= VIBRATION_TOLERANCE_HZ;
        const inVibrationDb = Number.isFinite(dbDiff) && dbDiff <= VIBRATION_TOLERANCE_DB;

        // Set the target resonance strain based on whether audio is playing and how close the settings are
        let targetStrain = 0;
        if (this.playing) {
            if (canBreak) {
                targetStrain = 1;
            } else if (inVibrationFreq && inVibrationDb) {
                // Blend normalized frequency and decibel proximity into a 0.55 to 0.90 strain range
                const freqCloseness = 1 - freqDiff / VIBRATION_TOLERANCE_HZ;
                const dbCloseness = 1 - dbDiff / VIBRATION_TOLERANCE_DB;
                const avgCloseness = (freqCloseness + dbCloseness) / 2;
                targetStrain = 0.55 + avgCloseness * 0.35;
            } else {
                // Off-target audio produces only a faint background tremor
                targetStrain = 0.04;
            }
        }

        // Smoothly ramp glass strain up and down so resonance builds and fades naturally over time
        const ringTime = 0.45;
        this.glassStrain += (targetStrain - this.glassStrain) * (1 - Math.exp(-deltaTime / ringTime));

        // Oscillate lighter and darker while vibrating so resonance is clearly visible from the front camera
        const material = this.glassPane.material;
        if (this.glassStrain > 0.01) {
            const pulse = Math.sin(elapsedTime * 18);
            const intensity = Math.min(this.glassStrain, 1);
            if (pulse >= 0) {
                // Brighten tint and raise opacity on the positive half of the pulse wave
                material.color.copy(GLASS_BASE_COLOR).lerp(GLASS_LIGHT_COLOR, pulse * intensity);
                material.opacity = GLASS_BASE_OPACITY + pulse * intensity * 0.48;
            } else {
                // Deepen tint and lower opacity on the negative half of the pulse wave
                material.color.copy(GLASS_BASE_COLOR).lerp(GLASS_DARK_COLOR, -pulse * intensity);
                material.opacity = Math.max(0.06, GLASS_BASE_OPACITY + pulse * intensity * 0.16);
            }
        } else {
            // Restore the glass pane's resting color and transparency when strain settles
            material.color.copy(GLASS_BASE_COLOR);
            material.opacity = GLASS_BASE_OPACITY;
        }

        // Slow, exaggerated rendering keeps the subpixel, audio-rate vibration visible.
        const shimmer = Math.sin(elapsedTime * 40) * this.glassStrain * 0.03;
        this.glassPane.position.x = shimmer;
        this.glassPane.position.z = BACK_Z - 0.12 + shimmer;

        // Shatter only when the sound playing cycle finishes with valid resonance and amplitude
        if (!cycleEnded || !canBreak) return;

        // Shatters the glass barrier, spawns falling shards, removes its physics collider, and log the shatter event
        if (this.glassBroken) return;

        this.glassBroken = true;
        logger.logAction(`glass_shattered_${this.frequency}_hz_${this.soundPressureLevel.toFixed(1)}_db`);
        this.glassPane.removeFromParent();
        for (const glint of this.objects.glints) glint.removeFromParent();
        this.glassShards = new THREE.Group();
        this.glassShards.userData.noPlayerCollision = true;
        this.glassShards.position.z = BACK_Z - 0.12;
        for (let row = 0; row < 4; row++) {
            for (let column = 0; column < 4; column++) {
                for (const corners of [
                    [-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0],
                    [0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0],
                ]) {
                    const geometry = new THREE.BufferGeometry();
                    geometry.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
                    geometry.computeVertexNormals();
                    const shard = new THREE.Mesh(geometry, this.glassPane.material);
                    shard.position.set(column - 1.5, row + 0.5, 0);
                    this.glassShards.add(shard);
                }
            }
        }
        this.scene.add(this.glassShards);
        this.shatterTime = 0;

        // Remove the glass physics collider and clear it from both players' interaction ranges
        if (this.physicsEngine && this.glassBacking?.userData?.collider) {
            this.physicsEngine.world.removeCollider(this.glassBacking.userData.collider, true);
            this.glassBacking.userData.collider = null;
            this.physicsEngine.world.updateSceneQueries();
        }
        if (this.player1?.getInRange().includes("glass-barrier")) {
            this.player1.removeFromRange("glass-barrier");
        }
        if (this.player2?.getInRange().includes("glass-barrier")) {
            this.player2.removeFromRange("glass-barrier");
        }
    }

    // Updates room timer, station controls, playback pulse, glass strain, exit door, and analyzer displays each frame
    animate(elapsedTime, deltaTime, inputs) {
        this.currentTime = elapsedTime;
        if (this.roomStartTime === null) this.roomStartTime = elapsedTime;

        const timeoutSwitch = this.#updateRoomTimer(elapsedTime);
        if (timeoutSwitch) return timeoutSwitch;

        this.#updateStationControls(deltaTime, inputs);
        const cycleEnded = this.#updatePlayback(elapsedTime);
        this.#updateGlass(elapsedTime, deltaTime, cycleEnded);
        this.#updateAnalyzers();

        if (this.exitDoor) {
            if (this.exitDoor.open) {
                const switchRoom = this.#doorIsOpen(this.exitDoor, elapsedTime, deltaTime);
                if (switchRoom) return switchRoom;
            } else if (this.exitDoor.panel.rotation.y > 0) {
                // Smoothly swing a closed/timed-out door back to its shut position
                this.exitDoor.panel.rotation.y = Math.max(
                    0,
                    this.exitDoor.panel.rotation.y - deltaTime * 2,
                );
            }
        }

        const { water, tuner } = this.objects;
        const waterHeight = Math.max(0.001, this.waterLevel * 2.6);
        water.scale.y = waterHeight / 1.4;
        water.position.y = 0.25 + waterHeight / 2;
        tuner.position.x = -1.15 + this.tunerPosition * 2.3;
        const vibration = this.playing ? Math.sin(elapsedTime * (5 + this.tunerPosition * 7) * Math.PI * 2) *
            this.waterLevel * 0.065 : 0;
        this.speakerCone.position.y = 0.39 + vibration;
        this.speakerCap.position.y = 0.49 + vibration;

        if (this.glassBroken) {
            if (this.glassShards) {
                this.shatterTime += deltaTime;
                this.glassShards.position.y = -4.9 * this.shatterTime ** 2;
                for (const [index, shard] of this.glassShards.children.entries()) {
                    shard.position.z += (index % 2 ? 1 : -1) * deltaTime;
                    shard.rotation.x += deltaTime * (1 + index % 3);
                }
                if (this.shatterTime >= 1.2) {
                    for (const shard of this.glassShards.children) shard.geometry.dispose();
                    this.glassShards.removeFromParent();
                    this.glassShards = null;
                }
            }
        }

        return null;
    }
}

export default ResonanceLab;