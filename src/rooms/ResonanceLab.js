import * as THREE from 'three';
import Player from "../game/core/Player.js";
import PlayerController from "../game/core/PlayerController.js";
import BaseRoom from "./BaseRoom.js";
import { addResonanceLabObjects } from "./ResonanceLabObjects.js";

const ROOM_W = 20;
const ROOM_D = 16;
const WALL_H = 5;
const HALL_W = 4;
const HALL_H = 4;
const HALL_LEN = 14;
const BACK_Z = -ROOM_D / 2;
const GLASS_FREQUENCY = 600;
const MIN_FREQUENCY = 300;
const MAX_FREQUENCY = 900;
const FREQUENCY_TOLERANCE = 0.05;
const GLASS_Q = 120;
const MIN_TANK_DB = 75;
const MAX_TANK_DB = 135;
const MIN_BREAK_DB = 108;
const MAX_BREAK_DB = 112;
const REFERENCE_PRESSURE = 0.00002;
const FRACTURE_PRESSURE = REFERENCE_PRESSURE * 10 ** (MIN_BREAK_DB / 20) * 0.8;

const v = (x, y, z) => new THREE.Vector3(x, y, z);


class ResonanceLab extends BaseRoom {
    constructor(canvasWidth, canvasHeight) {
        super(canvasWidth, canvasHeight);
        this.speakerBodyMaterial = null;
        this.speakerConeMaterial = null;
        this.waterLevel = 0.5;
        this.tunerPosition = 0.5;
        this.playing = false;
        this.tunerOperator = null;
        this.glassStrain = 0;
        this.glassBroken = false;
        this.doorOpen = false;
        this.completed = false;
        this.waveDisplays = [];
        this.build();
    }

    build() {
        this.#setUpCameraAndLights();
        this.#setUpFloorAndWalls();
        this.#setUpGlassPane();
        this.#setUpSpeaker();
        this.#setUpAnalyzerWires();
        this.#setUpWaveDisplay();
        this.#setUpReadouts();
        this.apparatus = addResonanceLabObjects(this.scene);
        this.exitDoorPosition = this.apparatus.exit.localToWorld(v(1.5, 0, 0));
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
        glassPane.userData.physics = { mass: 0, restitution: 0 };
        this.glassPane = glassPane;
        this.scene.add(glassPane);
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

    #setUpAnalyzerWires() {
        this.#addAnalyzerWire(
            [
                [-5, 0.15, -0.3],
                [-5.2, 0.07, -0.8],
                [-5.4, 0.06, -2.3],
                [-5.6, 0.06, -4.5],
                [-5.8, 0.06, -6.7],
                [-6, 0.06, -7.35],
                [-6, 0.08, -7.7],
                [-6, 0.25, BACK_Z + 0.03],
                [-6, 0.45, BACK_Z + 0.03],
                [-6, 1.02, BACK_Z + 0.03],
            ],
            0x55e6ff,
        );
        this.#addAnalyzerWire(
            [
                [1.4, 0.7, 2.6],
                [1.9, 0.7, 2.6],
                [2.25, 0.25, 2.6],
                [2.4, 0.07, 2.2],
                [2.45, 0.06, 1.4],
                [2.4, 0.06, -0.8],
                [2.4, 0.06, -2.3],
                [4.3, 0.06, -4.5],
                [5.8, 0.06, -6.7],
                [6, 0.06, -7.35],
                [6, 0.08, -7.7],
                [6, 0.25, BACK_Z + 0.03],
                [6, 0.45, BACK_Z + 0.03],
                [6, 1.02, BACK_Z + 0.03],
            ],
            0xffc66d,
        );
    }

    #setUpWaveDisplay() {
        this.#addWaveDisplay(-6, "#55e6ff", this.waterLevel * 100, 4);
        this.#addWaveDisplay(6, "#ffc66d", 75, this.frequency * 0.01);
    }

    #setUpReadouts() {
        this.frequencyReadout = this.#addReadout(6, "frequency-readout", "#ffc66d");
        this.decibelReadout = this.#addReadout(-6, "decibel-readout", "#55e6ff");
        this.#updateReadouts();
    }

    #addReadout(x, name, color) {
        const canvas = document.createElement("canvas");
        canvas.width = 512;
        canvas.height = 128;
        const context = canvas.getContext("2d");
        if (!context) throw new Error(`Unable to create the ${name}.`);
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(2.8, 0.7),
            new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
        );
        mesh.name = name;
        mesh.position.set(x, 3.65, BACK_Z + 0.02);
        this.scene.add(mesh);
        return { context, texture, mesh, color, value: null };
    }

    #updateReadouts() {
        this.#updateReadout(this.frequencyReadout, this.frequency, `${this.frequency} Hz`);
        this.#updateReadout(this.decibelReadout, this.soundPressureLevel,
            `${this.waterLevel === 0 ? "-inf" : this.soundPressureLevel.toFixed(1)} dB`);
    }

    #updateReadout(readout, value, text) {
        if (readout.value === value) return;
        readout.value = value;
        const { context } = readout;
        context.fillStyle = "#06101a";
        context.fillRect(0, 0, 512, 128);
        context.fillStyle = readout.color;
        context.font = "bold 72px monospace";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(text, 256, 64);
        readout.texture.needsUpdate = true;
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

    #addAnalyzerWire(points, color) {
        const path = new THREE.CatmullRomCurve3(
            points.map(([x, y, z]) => v(x, y, z)),
        );
        const wire = new THREE.Mesh(
            new THREE.TubeGeometry(path, 72, 0.025, 8, false),
            new THREE.MeshStandardMaterial({
                color,
                metalness: 0.2,
                roughness: 0.55,
            }),
        );
        this.scene.add(wire);
    }

    #addWaveDisplay(x, color, amplitude, cycles) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 512;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Unable to create a waveform display.");

        this.#drawWaveDisplay(context, color, amplitude, cycles);

        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        this.waveDisplays.push({ context, texture, color });
        const screen = new THREE.Mesh(
            new THREE.PlaneGeometry(2.8, 2),
            new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }),
        );
        screen.position.set(x, 2, BACK_Z + 0.01);
        screen.name = x < 0 ? "amplitude-analyzer" : "frequency-analyzer";
        this.scene.add(screen);

    }

    #drawWaveDisplay(context, color, amplitude, cycles) {
        const canvas = context.canvas;
        context.fillStyle = "#06101a";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = color;
        context.font = "bold 32px monospace";
        context.fillText("LOREM IPSUM", 32, 54);
        context.font = "bold 24px monospace";
        ["Dolor sit amet,", "consectetur adipiscing", "elit. Sed do eiusmod."].forEach(
            (line, index) => context.fillText(line, 32, 100 + index * 36),
        );

        const left = 32,
            right = 480,
            top = 225,
            bottom = 468;
        context.strokeStyle = "rgba(110, 180, 210, 0.2)";
        context.lineWidth = 1;
        for (let gridX = left; gridX <= right; gridX += 56) {
            context.beginPath();
            context.moveTo(gridX, top);
            context.lineTo(gridX, bottom);
            context.stroke();
        }
        for (let gridY = top; gridY <= bottom; gridY += 52) {
            context.beginPath();
            context.moveTo(left, gridY);
            context.lineTo(right, gridY);
            context.stroke();
        }

        context.beginPath();
        for (let i = 0; i <= 160; i++) {
            const progress = i / 160;
            const px = left + progress * (right - left);
            const py =
                (top + bottom) / 2 - Math.sin(progress * Math.PI * 2 * cycles) * amplitude;
            if (i === 0) context.moveTo(px, py);
            else context.lineTo(px, py);
        }
        context.strokeStyle = color;
        context.lineWidth = 5;
        context.shadowColor = color;
        context.shadowBlur = 12;
        context.stroke();
        context.shadowBlur = 0;

    }

    setUpPlayers() {
        // TODO need to set up player spawn for this room
        const geometry = new THREE.CapsuleGeometry(0.3, 1, 8, 8);
        const materialR = new THREE.MeshStandardMaterial({ color: 0xff0000 });
        const materialB = new THREE.MeshStandardMaterial({ color: 0x0000ff });

        const mesh1 = new THREE.Mesh(geometry, materialR);
        mesh1.castShadow = true;
        mesh1.position.set(-5, 0.7, 7);
        this.scene.add(mesh1);

        const mesh2 = new THREE.Mesh(geometry, materialB);
        mesh2.castShadow = true;
        mesh2.position.set(5, 0.7, 7);
        this.scene.add(mesh2);

        this.setPlayer1(Player.withModel(mesh1, "player1", 0xd93645));
        this.setPlayer2(Player.withModel(mesh2, "player2", 0x287bd1));
    }

    enablePhysics(physicsEngine) {
        this.physicsEngine = physicsEngine;
        this.physicsEngine.addScene(this.scene);
        this.addPlayerBoundary(ROOM_W, WALL_H, 0.2, 0, WALL_H / 2, ROOM_D / 2);

        this.player1.enablePhysics(this.physicsEngine);
        this.player2.enablePhysics(this.physicsEngine);

        this.controller = new PlayerController(this.physicsEngine);
        this.controller.acticateImpulsesToDynamicBodies(3);
        this.controller.characterController.enableAutostep(0.25, 0.1, false);
        this.controller.characterController.enableSnapToGround(0.3);
        this.controller.verticalSpeed = -3;
        this.addPlayerBoundary(ROOM_W, 0.1, ROOM_D + HALL_LEN,
            0, -0.05, -HALL_LEN / 2);

        this.initInteractables();
    }

    get frequency() {
        return 5 * Math.round(
            (MIN_FREQUENCY + this.tunerPosition * (MAX_FREQUENCY - MIN_FREQUENCY)) / 5,
        );
    }

    get soundPressure() {
        return this.waterLevel === 0 ? 0 :
            REFERENCE_PRESSURE * 10 ** (this.soundPressureLevel / 20);
    }

    get soundPressureLevel() {
        return this.waterLevel === 0 ? -Infinity :
            MIN_TANK_DB + this.waterLevel * (MAX_TANK_DB - MIN_TANK_DB);
    }

    nearExitDoor(player) {
        const position = player.mesh.position;
        return position.z >= this.exitDoorPosition.z &&
            Math.hypot(position.x - this.exitDoorPosition.x,
                position.z - this.exitDoorPosition.z) <= 1.8;
    }

    nearestControl(player) {
        const options = [...this.apparatus.valves, this.apparatus.tuner];
        return options.map(object => {
            const position = object.getWorldPosition(new THREE.Vector3());
            return { object, distance: Math.hypot(
                player.mesh.position.x - position.x, player.mesh.position.z - position.z,
            ) };
        }).filter(option => option.distance <= 1.65)
            .sort((a, b) => a.distance - b.distance)[0]?.object;
    }

    handleKeyDown(event) {
        if (event.repeat) return;
        const player = event.code === "KeyE" ? this.player1 :
            event.code === "KeyM" ? this.player2 : null;
        if (!player) return;
        event.preventDefault();
        if (this.tunerOperator === player) {
            this.tunerOperator = null;
            return;
        }
        const control = this.nearestControl(player);
        if (control === this.apparatus.tuner) {
            if (!this.tunerOperator) this.tunerOperator = player;
        } else if (control) {
            this.waterLevel = THREE.MathUtils.clamp(
                this.waterLevel + (control === this.apparatus.valves[0] ? 0.1 : -0.1), 0, 1,
            );
            control.rotation.z += control === this.apparatus.valves[0] ? Math.PI / 4 : -Math.PI / 4;
        }
    }

    movePlayers(deltaTime, movements) {
        const operator = this.tunerOperator;
        if (operator) {
            const movement = operator === this.player1 ? movements.movement1 : movements.movement2;
            this.tunerPosition = THREE.MathUtils.clamp(
                this.tunerPosition + movement.right * deltaTime * 0.08, 0, 1,
            );
            movements = {
                ...movements,
                [operator === this.player1 ? "movement1" : "movement2"]: { forward: 0, right: 0 },
            };
        }
        super.movePlayers(deltaTime, movements);
    }

    #updateGlass(time, deltaTime) {
        if (this.glassBroken) return;
        // These gameplay windows intentionally replace a real glass's narrow resonance curve.
        const frequencyMatches = Math.abs(this.frequency - GLASS_FREQUENCY) <=
            GLASS_FREQUENCY * FREQUENCY_TOLERANCE;
        const levelMatches = this.soundPressureLevel >= MIN_BREAK_DB &&
            this.soundPressureLevel <= MAX_BREAK_DB;
        const target = this.playing && frequencyMatches && levelMatches ?
            this.soundPressure / FRACTURE_PRESSURE : 0;
        const ringTime = GLASS_Q / (Math.PI * GLASS_FREQUENCY);
        this.glassStrain += (target - this.glassStrain) * (1 - Math.exp(-deltaTime / ringTime));
        // Slow, exaggerated rendering keeps the subpixel, audio-rate vibration visible.
        this.glassPane.position.z = BACK_Z - 0.12 + Math.sin(time * 40) * this.glassStrain * 0.035;
        if (target <= 1 || this.glassStrain < 1) return;
        this.glassBroken = true;
        this.glassPane.removeFromParent();
        for (const glint of this.apparatus.glints) glint.removeFromParent();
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
        if (this.glassPane.userData.collider) {
            this.physicsEngine.world.removeCollider(this.glassPane.userData.collider, true);
            this.physicsEngine.world.updateSceneQueries();
        }
    }

    #updateExit(deltaTime) {
        if (this.glassBroken &&
            [this.player1, this.player2].some(player => this.nearExitDoor(player))) {
            this.doorOpen = true;
        }
        if (this.doorOpen) {
            this.apparatus.exit.rotation.y = Math.min(Math.PI / 2,
                this.apparatus.exit.rotation.y + deltaTime);
        }
        if (this.doorOpen && !this.completed) {
            this.completed = true;
            this.onPuzzleComplete?.();
        }
    }

    animate(time, { delta, deltaTime = delta ?? 0 } = {}) {
        const players = [this.player1, this.player2];
        const occupants = this.apparatus.pads.map(({ pad, button }) => {
            const standing = players.filter(player => {
                const position = player.mesh.position;
                const feet = position.y - player.mesh.geometry.parameters.height / 2;
                return Math.hypot(position.x - pad.position.x, position.z - pad.position.z) <= 0.68 &&
                    feet >= 0.1 && feet <= 0.3;
            });
            button.position.y = standing.length ? -0.05 : 0;
            return standing;
        });
        this.playing = occupants[0].some(first => occupants[1].some(second => first !== second));
        this.#updateGlass(time, deltaTime);
        this.#updateExit(deltaTime);
        this.#updateReadouts();

        const { water, tuner } = this.apparatus;
        const waterHeight = Math.max(0.001, this.waterLevel * 2.6);
        water.scale.y = waterHeight / 1.4;
        water.position.y = 0.25 + waterHeight / 2;
        tuner.position.x = -1.15 + this.tunerPosition * 2.3;
        const vibration = this.playing ? Math.sin(time * (5 + this.tunerPosition * 7) * Math.PI * 2) *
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

        const reading = `${this.frequency}:${this.waterLevel}`;
        if (this.lastReading !== reading) {
            this.lastReading = reading;
            for (const [index, display] of this.waveDisplays.entries()) {
                this.#drawWaveDisplay(display.context,
                    display.color, index === 0 ? this.waterLevel * 100 : 75,
                    index === 0 ? 4 : this.frequency * 0.01);
                display.texture.needsUpdate = true;
            }
        }

        for (const [index, player] of players.entries()) {
            const prompt = document.getElementById(`player${index + 1}-material-prompt`);
            if (!prompt) continue;
            const key = index === 0 ? "E" : "M";
            const name = index === 0 ? "Red" : "Blue";
            const control = this.nearestControl(player);
            let text = "";
            if (this.tunerOperator === player) {
                text = `${name}: ${index === 0 ? "A/D" : "Left/Right"} - Adjust Frequency | ${key} - Release`;
            } else if (control === tuner) {
                if (!this.tunerOperator) text = `${name}: ${key} - Adjust Frequency`;
            } else if (control) {
                text = `${name}: ${key} - ${control === this.apparatus.valves[0] ? "Increase" : "Decrease"} Water`;
            }
            if (prompt.textContent !== text) prompt.textContent = text;
            prompt.hidden = !text;
        }
    }
}

export default ResonanceLab;