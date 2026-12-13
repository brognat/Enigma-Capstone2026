// Gameplay coefficients for sunlight transmission, absorption, and insulation.
const MATERIALS = {
  plastic: { transmission: 0.05, absorption: 0.9, heatTransfer: 0.65, insulation: 0.95 },
  aluminum: { transmission: 0.05, absorption: 0.1, heatTransfer: 0.12, insulation: 0.1 },
  cloth: { transmission: 0.25, absorption: 0.35, heatTransfer: 0.2, insulation: 0.8 },
};

export function shelterTemperature(ambientTemperature, pieces) {
  const sunlight = (ambientTemperature - 80) / 19;
  const materialAt = (section, slot) => {
    const piece = pieces.find(item => item.section === section && item.slot === slot);
    return piece ? MATERIALS[piece.material] : null;
  };
  let roofGain = 0;
  for (let slot = 0; slot < 2; slot++) {
    const material = materialAt("roof", slot);
    roofGain += material ? material.transmission + material.absorption * material.heatTransfer : 1;
  }
  roofGain /= 2;
  let insulation = 0;
  let wallGain = 0;
  for (const [section, slot, weight] of [
    ["left", 0, 0.1], ["right", 0, 0.1], ["back", 0, 0.4], ["back", 1, 0.4],
  ]) {
    const material = materialAt(section, slot);
    if (!material) continue;
    insulation += material.insulation * weight;
    wallGain += material.absorption * material.heatTransfer * weight;
  }
  const airExchange = sunlight * 1.91;
  return 95.164 + airExchange + 2 * insulation + sunlight * (4 * roofGain + 0.7 * wallGain);
}
