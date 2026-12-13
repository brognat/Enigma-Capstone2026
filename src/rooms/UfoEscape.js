import * as THREE from "three";

const ARRIVAL_SECONDS = 1.8;
const BEAM_SECONDS = 0.9;
const FADE_SECONDS = 0.85;
const TOTAL_SECONDS = ARRIVAL_SECONDS + BEAM_SECONDS + FADE_SECONDS;

export default class UfoEscape extends THREE.Group {
  constructor(camera, target) {
    super();
    this.name = "ufo-escape";
    this.userData.noPlayerCollision = true;
    this.camera = camera;
    this.target = target.clone();
    this.elapsed = 0;
    this.started = false;
    this.visible = false;

    this.saucer = new THREE.Group();
    this.saucer.name = "escape-saucer";
    this.add(this.saucer);

    const body = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 32, 16),
      new THREE.MeshStandardMaterial({
        color: 0x858d98, metalness: 0.6, roughness: 0.4,
      }),
    );
    body.scale.y = 0.22;
    this.saucer.add(body);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x71c8b3, roughness: 0.25 }),
    );
    dome.position.y = 0.25;
    this.saucer.add(dome);

    const green = new THREE.MeshBasicMaterial({ color: 0x80ff87 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2, 0.08, 8, 40), green);
    rim.rotation.x = Math.PI / 2;
    this.saucer.add(rim);
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), green);
      lamp.position.set(1.7 * Math.cos(angle), -0.3, 1.7 * Math.sin(angle));
      this.saucer.add(lamp);
    }

    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 2.8, 8, 32, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x62ff78, transparent: true, opacity: 0,
        side: THREE.DoubleSide, depthWrite: false,
      }),
    );
    this.beam.name = "ufo-green-beam";
    this.beam.position.copy(this.target).add(new THREE.Vector3(0, 4.05, 0));
    this.beam.visible = false;
    this.add(this.beam);

    this.beamLight = new THREE.SpotLight(0x62ff78, 0, 14, Math.PI / 8, 0.5, 1);
    this.beamLight.position.copy(this.target).add(new THREE.Vector3(0, 8, 0));
    this.beamLight.target.position.copy(this.target);
    this.add(this.beamLight, this.beamLight.target);

    // The fade stays in the scene; the message reuses the chatbot's UI.
    this.screen = new THREE.Group();
    this.screen.name = "escape-screen";
    this.fade = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        color: 0x000000, transparent: true, opacity: 0,
        depthTest: false, depthWrite: false, toneMapped: false,
      }),
    );
    this.fade.renderOrder = 1000;
    this.screen.add(this.fade);
    this.confetti = this.createConfetti();
    this.confettiTime = 0;
    this.screen.add(this.confetti);
    this.message = this.createMessage();
    this.add(this.screen);
  }

  createMessage() {
    const root = document.getElementById("game-root");
    const robot = document.querySelector(
      ".robot-face[data-ai-mode]:not([hidden])",
    ) || document.querySelector(".robot-face--full[data-ai-mode]");
    if (!root || !robot) {
      throw new Error("Unable to find the scene or chatbot for the escape message.");
    }
    const message = document.createElement("div");
    message.className = "ufo-escape-message";
    message.setAttribute("role", "status");
    message.hidden = true;

    const avatar = document.createElement("span");
    avatar.className = "robot-chat-avatar";
    avatar.setAttribute("aria-hidden", "true");
    const face = document.createElement("span");
    face.className = robot.className;
    face.replaceChildren(
      ...Array.from(robot.children, (child) => child.cloneNode(true)),
    );
    avatar.append(face);
    const text = document.createElement("p");
    text.className = "robot-chat-message";
    text.textContent = "You Escaped!";
    message.append(avatar, text);
    root.append(message);
    return message;
  }

  createConfetti() {
    const confetti = new THREE.Group();
    confetti.name = "escape-confetti";
    confetti.visible = false;
    const geometry = new THREE.PlaneGeometry(1, 1);
    const materials = [0xffd166, 0xef476f, 0x06d6a0, 0x66bfff, 0xc792ea].map(
      color => new THREE.MeshBasicMaterial({
        color, transparent: true, depthTest: false, depthWrite: false,
        side: THREE.DoubleSide, toneMapped: false,
      }),
    );
    for (let i = 0; i < 60; i++) {
      const piece = new THREE.Mesh(geometry, materials[i % materials.length]);
      piece.renderOrder = 1001;
      piece.userData = {
        x: Math.random() - 0.5,
        delay: Math.random() * 2,
        speed: 0.2 + Math.random() * 0.15,
        spin: (Math.random() - 0.5) * 5,
      };
      confetti.add(piece);
    }
    return confetti;
  }

  start() {
    if (this.started) return false;
    this.started = true;
    this.visible = true;
    this.update(0);
    return true;
  }

  update(deltaTime) {
    if (!this.started) return;
    this.elapsed = Math.min(this.elapsed + deltaTime, TOTAL_SECONDS);
    const arrival = THREE.MathUtils.smoothstep(this.elapsed, 0, ARRIVAL_SECONDS);
    this.saucer.position.copy(this.target);
    this.saucer.position.x -= 24 * (1 - arrival);
    this.saucer.position.y += 8.5;

    const beamTime = this.elapsed - ARRIVAL_SECONDS;
    this.beam.visible = beamTime >= 0;
    const beamStrength = THREE.MathUtils.clamp(beamTime / 0.25, 0, 1);
    this.beam.material.opacity = 0.24 * beamStrength;
    this.beamLight.intensity = 35 * beamStrength;

    const fade = THREE.MathUtils.clamp(
      (beamTime - BEAM_SECONDS) / FADE_SECONDS, 0, 1,
    );
    this.fade.material.opacity = fade;
    this.message.hidden = fade === 0;
    this.message.style.opacity = String(THREE.MathUtils.clamp(fade * 2, 0, 1));

    this.camera.getWorldPosition(this.screen.position);
    this.camera.getWorldQuaternion(this.screen.quaternion);
    this.screen.translateZ(-1);
    const height = 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.getEffectiveFOV()) / 2);
    const width = height * this.camera.aspect;
    this.fade.scale.set(width * 1.01, height * 1.01, 1);

    this.confetti.visible = fade > 0;
    if (fade > 0) this.confettiTime += deltaTime;
    for (const piece of this.confetti.children) {
      const { x, delay, speed, spin } = piece.userData;
      const time = this.confettiTime - delay;
      piece.visible = time >= 0;
      piece.position.set(
        x * width + Math.sin(time * 2 + delay) * height * 0.015,
        (0.55 - (Math.max(time, 0) * speed) % 1.15) * height,
        0.01,
      );
      piece.scale.set(height * 0.012, height * 0.022, 1);
      piece.rotation.set(0, time * spin, time * spin * 0.6);
    }
  }
}
