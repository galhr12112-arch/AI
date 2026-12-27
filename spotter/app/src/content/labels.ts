import type { Equipment, Goal, Level, Muscle, Pattern } from '../engine/types';

export const MUSCLE_LABEL: Record<Muscle, string> = {
  chest: 'Chest', front_delts: 'Front delts', side_delts: 'Side delts', rear_delts: 'Rear delts', triceps: 'Triceps',
  biceps: 'Biceps', forearms: 'Forearms', lats: 'Lats', upper_back: 'Upper back', traps: 'Traps', lower_back: 'Lower back',
  abs: 'Abs', obliques: 'Obliques', glutes: 'Glutes', quads: 'Quads', hamstrings: 'Hamstrings', adductors: 'Inner thighs', calves: 'Calves',
};
export const EQUIPMENT_LABEL: Record<Equipment, string> = {
  barbell: 'Barbell', rack: 'Squat rack', bench: 'Bench', dumbbell: 'Dumbbells', kettlebell: 'Kettlebells', ez_bar: 'EZ bar',
  trap_bar: 'Trap bar', smith: 'Smith machine', cable: 'Cable station', lat_pulldown: 'Lat pulldown', row_machine: 'Row machine',
  chest_press: 'Chest press', pec_deck: 'Pec deck', shoulder_press: 'Shoulder press machine', leg_press: 'Leg press',
  hack_squat: 'Hack squat', leg_extension: 'Leg extension', leg_curl: 'Leg curl', calf_machine: 'Calf machine',
  hip_machine: 'Hip machine', assisted_pullup: 'Assisted pull-up', pullup_bar: 'Pull-up bar', dip_bars: 'Dip bars',
  back_extension: 'Back extension', band: 'Resistance bands', ab_wheel: 'Ab wheel', box: 'Box or step', landmine: 'Landmine',
};
export const PATTERN_LABEL: Record<Pattern, string> = {
  squat: 'Squat', hinge: 'Hinge', lunge: 'Single-leg', h_push: 'Horizontal push', incline_push: 'Incline push', v_push: 'Overhead push',
  h_pull: 'Horizontal pull', v_pull: 'Vertical pull', chest_iso: 'Chest isolation', side_delt: 'Side delts', rear_delt: 'Rear delts',
  biceps: 'Biceps', triceps: 'Triceps', quad_iso: 'Quad isolation', ham_iso: 'Hamstring isolation', glute_iso: 'Glute isolation',
  adductor: 'Inner thigh', calf: 'Calves', traps: 'Traps', core_flex: 'Core flexion', core_brace: 'Core bracing', core_rotate: 'Core rotation', carry: 'Carry',
};
export const GOAL_LABEL: Record<Goal, string> = { strength: 'Get stronger', muscle: 'Build muscle', fat_loss: 'Lose fat, keep muscle', general: 'Feel fit and capable' };
export const LEVEL_LABEL: Record<Level, string> = { beginner: 'New to lifting', intermediate: 'Some experience', advanced: 'Experienced' };
export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DAY_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const ALL = Object.keys(EQUIPMENT_LABEL) as Equipment[];
export const EQUIPMENT_PRESETS: { id: string; name: string; hint: string; equipment: Equipment[] }[] = [
  { id: 'full', name: 'Full gym', hint: 'Racks, machines, cables and free weights', equipment: ALL.filter((e) => !['landmine', 'ab_wheel', 'trap_bar', 'box'].includes(e)) },
  { id: 'barbell', name: 'Garage gym', hint: 'Barbell, rack, bench and dumbbells', equipment: ['barbell', 'rack', 'bench', 'dumbbell', 'pullup_bar', 'band'] },
  { id: 'dumbbell', name: 'Dumbbells at home', hint: 'Dumbbells and a bench', equipment: ['dumbbell', 'bench', 'band'] },
  { id: 'none', name: 'No equipment', hint: 'Bodyweight only', equipment: [] },
];
export const EQUIPMENT_GROUPS: { title: string; items: Equipment[] }[] = [
  { title: 'Free weights', items: ['barbell', 'dumbbell', 'kettlebell', 'ez_bar', 'trap_bar', 'landmine'] },
  { title: 'Stations', items: ['rack', 'bench', 'smith', 'pullup_bar', 'dip_bars', 'back_extension', 'box'] },
  { title: 'Upper-body machines', items: ['cable', 'lat_pulldown', 'row_machine', 'chest_press', 'pec_deck', 'shoulder_press', 'assisted_pullup'] },
  { title: 'Lower-body machines', items: ['leg_press', 'hack_squat', 'leg_extension', 'leg_curl', 'calf_machine', 'hip_machine'] },
  { title: 'Small kit', items: ['band', 'ab_wheel'] },
];
