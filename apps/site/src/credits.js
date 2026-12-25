/* Poly Haven assets on the desk. All CC0: credit is not required, it is just right. */
export const ASSETS = [
  ['desk_lamp_arm_01', 'Kuutti Siitonen'],
  ['metal_office_desk', 'Ulan Cabanilla'],
  ['classic_laptop', 'Arrangemonk'],
  ['office_notepads', 'Ulan Cabanilla'],
  ['potted_plant_04', 'James Ray Cock'],
  ['WetFloorSign_01', 'Fran Calvente'],
  ['mousetrap', 'GreenPixel'],
  ['filmstrip_projector_8mm', 'PeterM'],
  ['book_encyclopedia_set_01', 'John Malcolm'],
  ['Television_01', 'Gabriel Radić'],
  ['gamepad', 'Josh Dean'],
  ['Megaphone_01', 'Ethan Simon-Law'],
  ['wooden_spoon', 'Ronnie Barter'],
  ['rubber_duck_toy', 'Plat251'],
];
export const AUTHORS = [...new Set([...ASSETS.map(([, a]) => a), 'Yann Kervran'])];
