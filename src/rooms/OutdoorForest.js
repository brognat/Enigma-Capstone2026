import * as THREE from "three";

export function addOutdoorForest(scene, roomWidth, positions) {
  const forest = new THREE.Group();
  forest.name = "forest-boundary";
  scene.add(forest);
  const bark = new THREE.MeshStandardMaterial({ color: 0x68472e, roughness: 1 });
  const foliage = [0x285538, 0x386b42, 0x204b36].map(color =>
    new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true }));
  const trunkGeometry = new THREE.CylinderGeometry(0.14, 0.22, 1.3, 7);
  const crownLayers = [
    { geometry: new THREE.ConeGeometry(1.2, 1.7, 7), y: 1.85 },
    { geometry: new THREE.ConeGeometry(0.95, 1.6, 7), y: 2.6 },
    { geometry: new THREE.ConeGeometry(0.65, 1.5, 7), y: 3.25 },
  ];
  for (const side of [-1, 1]) {
    for (let row = 0; row < 2; row++) {
      positions.forEach((z, index) => {
        const tree = new THREE.Group();
        tree.name = `forest-tree-${side < 0 ? "left" : "right"}-${row}-${index}`;
        tree.position.set(
          side * (roomWidth / 2 + 1.6 + row * 2.6 + (index % 2) * 0.25),
          0,
          z + row * (index % 2 === 0 ? 0.2 : -0.2),
        );
        tree.scale.setScalar(0.85 + ((index + row * 2) % 5) * 0.05);
        tree.rotation.y = index * 0.7 + row * 0.4;
        const trunk = new THREE.Mesh(trunkGeometry, bark);
        trunk.position.y = 0.65;
        tree.add(trunk);
        for (const { geometry, y } of crownLayers) {
          const crown = new THREE.Mesh(geometry, foliage[(index + row) % foliage.length]);
          crown.position.y = y;
          tree.add(crown);
        }
        tree.traverse(object => {
          if (object.isMesh) {
            object.castShadow = true;
            object.receiveShadow = true;
          }
        });
        forest.add(tree);
      });
    }
  }
}
