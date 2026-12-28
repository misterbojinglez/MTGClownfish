/** Written by sound/export.py: the designed sounds in public/sfx/set, and how many takes each has. */
export const SET = {
  land_w: 2,
  land_u: 2,
  land_b: 2,
  land_r: 2,
  land_g: 2,
  land_c: 2,
  cast_w: 3,
  cast_u: 3,
  cast_b: 3,
  cast_r: 3,
  cast_g: 3,
  cast_m: 3,
  cast_c: 3,
  commander_cast: 1,
} as const;
export type SetSound = keyof typeof SET;
