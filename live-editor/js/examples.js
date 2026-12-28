/**
 * Canonical 6 grammar-audited shop examples (Round, Rectangular HSS, C-Channel, I-Beam, Angle Iron,
 * and 5-Part Flat True-Shape Nest with Daisy-Chain Cutting) and the 19-dialect plasma controller
 * registry matching `rotary_post_core::ORDERED_IDS`.
 */

export const FLAGSHIP_DIALECT_IDS = Object.freeze([
  'simcnc',
  'shopsabre_wincnc',
  'mach4_ess',
  'linuxcnc_qtplasmac',
  'langmuir_firecontrol',
]);

export const ALL_DIALECTS = Object.freeze([
  { id: 'simcnc', label: 'SimCNC', fullName: 'CSLab SimCNC (3.5 / 3.6+)', ext: '.nc', process: 'plasma', flagship: true },
  { id: 'shopsabre_wincnc', label: 'WinCNC', fullName: 'ShopSabre WinCNC + SideKick', ext: '.tap', process: 'plasma', flagship: true },
  { id: 'mach4_ess', label: 'Mach4 ESS', fullName: 'ArtSoft Mach4 + ESS / TMC3in1', ext: '.tap', process: 'plasma', flagship: true },
  { id: 'linuxcnc_qtplasmac', label: 'QTPlasmaC', fullName: 'LinuxCNC 2.9+ QTPlasmaC', ext: '.ngc', process: 'plasma', flagship: true },
  { id: 'langmuir_firecontrol', label: 'FireControl', fullName: 'Langmuir FireControl', ext: '.tap', process: 'plasma', flagship: true },

  { id: 'candcnc_commandcnc', label: 'CommandCNC', fullName: 'CandCNC CommandCNC (DTHC)', ext: '.ngc', process: 'plasma', flagship: false },
  { id: 'centroid_acorn', label: 'Acorn', fullName: 'Centroid Acorn CNC12', ext: '.nc', process: 'plasma', flagship: false },
  { id: 'edingcnc', label: 'EdingCNC', fullName: 'EdingCNC Plasma', ext: '.nc', process: 'plasma', flagship: false },
  { id: 'flashcut', label: 'FlashCut', fullName: 'FlashCut CNC Plasma', ext: '.nc', process: 'plasma', flagship: false },
  { id: 'generic_g94', label: 'Generic G94', fullName: 'Generic RS-274 G94', ext: '.nc', process: 'plasma', flagship: false },
  { id: 'grblhal', label: 'grblHAL', fullName: 'grblHAL 32-Bit Plasma', ext: '.nc', process: 'plasma', flagship: false },
  { id: 'hypertherm_eia', label: 'Hypertherm EIA', fullName: 'Hypertherm EDGE Connect EIA', ext: '.cnc', process: 'plasma', flagship: false },
  { id: 'mach3', label: 'Mach3', fullName: 'ArtSoft Mach3', ext: '.tap', process: 'plasma', flagship: false },
  { id: 'masso_g3', label: 'MASSO G3', fullName: 'MASSO G3 + DTHC', ext: '.nc', process: 'plasma', flagship: false },
  { id: 'myplasm_cnc', label: 'MyPlasm', fullName: 'Proma MyPlasm PRO / CNC', ext: '.tap', process: 'plasma', flagship: false },
  { id: 'planetcnc', label: 'PlanetCNC', fullName: 'PlanetCNC TNG Plasma', ext: '.nc', process: 'plasma', flagship: false },
  { id: 'starfire_fangling', label: 'Starfire', fullName: 'Starfire / Fangling Plasma', ext: '.nc', process: 'plasma', flagship: false },
  { id: 'torchmate_vmd', label: 'Torchmate VMD', fullName: 'Lincoln Torchmate VMD', ext: '.fgc', process: 'plasma', flagship: false },
  { id: 'uccnc', label: 'UCCNC', fullName: 'CNCdrive UCCNC', ext: '.nc', process: 'plasma', flagship: false },
]);

export const DIALECT_BY_ID = Object.freeze(
  Object.fromEntries(ALL_DIALECTS.map((d) => [d.id, d]))
);

export const EXAMPLES = Object.freeze([
  {
    id: 'round-rollcage',
    name: '1. Round Pipe: Roll-Cage Cluster',
    profile: 'Round',
    dialect: 'simcnc',
    description: '4130 chromoly cluster with auto degree-2 miters, two-sided saddle copes, and bolt hole.',
    source: `# 4130 chromoly roll-cage cluster: auto degree-2 miters + two-sided saddle copes
units in
machine simcnc
process plasma
material 4130_chromoly
chuck left keepout=3in
preview diag

let hoop_h = 42in
let width  = 48in

node BL (0, 0, 0)
node TL (0, 0, hoop_h)
node TR (width, 0, hoop_h)
node BR (width, 0, 0)

member hoop_top tube 1.75x0.120in from TL to TR
member post_l   tube 1.75x0.120in from BL to TL
member post_r   tube 1.75x0.120in from BR to TR
member harness  tube 1.50x0.095in from post_l@24in to post_r@24in
member diag     tube 1.50x0.095in from hoop_top@6in to harness@34in:
  hole dia=3/8in x=12in clock=0deg

joint auto at TL
joint auto at TR
joint cope harness.start -> post_l   gap=0.04in
joint cope harness.end   -> post_r   gap=0.04in
joint cope diag.start    -> hoop_top gap=0.04in clearance_mode=branch_radial
joint cope diag.end      -> harness  gap=0.04in
`,
  },
  {
    id: 'rect-hss-origami',
    name: '2. Rectangular HSS: Origami Fold Frame',
    profile: 'Rectangular',
    dialect: 'shopsabre_wincnc',
    description: 'HSS 2x2x0.120 table frame with continuous 3-segment origami arc-slot folds and coped crossbrace.',
    source: `# HSS 2x2x0.120 table frame: continuous 3-segment origami folded U-rail + box-coped brace
units mm
machine shopsabre_wincnc
process plasma
material mild_steel
chuck left keepout=80mm
preview top_bar

let span = 1200mm
let leg  = 700mm

node A (0, 0, 0)
node B (0, 0, leg)
node C (span, 0, leg)
node D (span, 0, 0)

member rail_l  hss 50.8x50.8x3.05mm corner_mode=astm_a500 from A to B
member top_bar hss 50.8x50.8x3.05mm corner_mode=astm_a500 from B to C:
  bolts face=top x=200mm nx=5 pitch=200mm dia=10.5mm
member rail_r  hss 50.8x50.8x3.05mm corner_mode=astm_a500 from C to D
member brace   hss 50.8x50.8x3.05mm corner_mode=astm_a500 from rail_l@50% to rail_r@50%:
  slot face=front x=600mm len=40mm w=12mm

joint fold rail_l.end  <-> top_bar.start style=arc_slot_wedge r=38mm k=0.42
joint fold top_bar.end <-> rail_r.start  style=arc_slot_wedge r=38mm k=0.42
joint cope brace.start  -> rail_l gap=1.0mm
joint cope brace.end    -> rail_r gap=1.0mm
`,
  },
  {
    id: 'channel-c8',
    name: '3. C-Channel: Flush C8x11.5 Platform Framing',
    profile: 'Channel',
    dialect: 'mach4_ess',
    description: 'C8x11.5 cross-channel double-coped flush into an open C8x11.5 stringer throat with flange bolts and slots.',
    source: `# Flush C8x11.5 platform framing: stringer throat opens +y; 1.0in copes clear AISC k_des=0.9375in
units in
machine mach4_ess
process plasma
material a36
chuck left keepout=4in
preview cross_ch

node S0 (0, 0, 0)
node S1 (72in, 0, 0)
node X1 (36in, 30in, 0)

member stringer channel C8x11.5 from S0 to S1 toes=+y:
  bolts face=top_flange x=6in nx=4 pitch=20in gage=1.375in dia=9/16in

member cross_ch channel C8x11.5 from stringer@36in to X1 toes=+x:
  bolts face=web x=4in nx=1 ny=2 gage_pitch=3in dia=11/16in
  slot face=bottom_flange x=15in gage=1.375in len=1.5in w=9/16in
  endcut straight

joint beam_cope cross_ch.start -> stringer top_cope=2.5x1.0in bottom_cope=2.5x1.0in r=0.5in gap=0.375in
`,
  },
  {
    id: 'ibeam-w8x18',
    name: '4. I-Beam: W8x18 AISC Double-Cope Shear End',
    profile: 'IBeam',
    dialect: 'linuxcnc_qtplasmac',
    description: 'Single-part fast path W8x18 beam with AISC double flange copes, 2x2 web shear bolts, MEP bore, and 22.5 deg miter.',
    source: `# Single-part fast path: W8x18 (d=8.14in) with double flange cope (remaining web=6.14in) & 2x2 bolts
units in
machine linuxcnc_qtplasmac
process plasma
material a992
chuck left keepout=6in

stock W8x18 len 96in

# Left end: 5.5x1.0in top & bottom flange copes (r=0.5in AISC J1.6 fillet) + 2x2 web shear bolts
startcut beam_cope top_cope=5.5x1.0in bottom_cope=5.5x1.0in r=0.5in
bolts face=web x=1.75in grid=2x2 pitch=2.5in gage_pitch=3.0in dia=13/16in

# Mid-span MEP web penetration + top-flange anchor bolts (gage=3.5in -> y = +/-1.75in)
cutout circle face=web x=48in y=0in dia=3.5in
bolts face=top_flange x=24in nx=2 ny=2 pitch=48in gage=3.5in dia=11/16in

# Right end: 22.5deg miter
endcut miter angle=22.5deg
`,
  },
  {
    id: 'angle-l3x3',
    name: '5. Angle Iron: L3x3x1/4 Mitered Frame Corner',
    profile: 'AngleIron',
    dialect: 'masso_g3',
    description: 'AISC L3x3x1/4 corner frame with coplanar back legs, 45 deg miter, heel-gage bolt rows, and leg notch.',
    source: `# AISC L3x3x1/4 corner frame: coplanar +y back legs (leg_a) & inner legs (leg_b) meet on 45deg miter
units in
machine masso_g3
process plasma
material a36
chuck left keepout=3in
preview leg_horiz

let span = 36in
let rise = 24in

node P0 (0, 0, 0)
node P1 (span, 0, 0)
node P2 (span, 0, rise)

member leg_horiz angle L3x3x1/4 from P0 to P1 legs=-z,-y:
  bolts face=leg_b x=3in nx=5 pitch=7.5in gage=1.75in dia=9/16in
  bolts face=leg_a x=6in nx=4 pitch=7.5in gage=1.75in dia=9/16in
  notch face=leg_b at=start len=1.5in depth=1.0in r=0.25in

member leg_vert angle L3x3x1/4 from P1 to P2 legs=+x,-y:
  bolts face=leg_a x=4in nx=3 pitch=8in gage=1.75in dia=9/16in
  endcut straight

joint miter leg_horiz.end <-> leg_vert.start gap=0.06in
`,
  },
  {
    id: 'flat-daisy-nest',
    name: '6. Flat Sheet: 5-Part True-Shape Nest (Daisy-Chain)',
    profile: 'Flat',
    dialect: 'simcnc',
    description: '5 interlocking 6mm A36 brackets, gussets, and flanges true-shape nested onto 1 plate with daisy-chain cutting.',
    source: `# 6mm A36 flat-sheet kit: 5 interlocking parts auto-nested with true-shape rotation & daisy-chain cutting
units mm
machine simcnc
process plasma
material a36
preview motor_gusset

# 1. Concave L-shaped motor mount gusset with heel lightening bore + 3 bolt holes
member motor_gusset plate 6mm at (0, 0, 0) dir (1, 0, 0) len 200mm:
  outline poly [(0, 0), (200, 0), (200, 72), (76, 72), (76, 180), (0, 180)] r=8mm
  cutout circle x=38mm y=36mm dia=34mm
  hole dia=12mm x=118mm y=36mm
  hole dia=12mm x=168mm y=36mm
  hole dia=12mm x=38mm y=138mm

# 2. Concave T-shaped shock-tower mounting tab with central eye + base bolt pair
member shock_tab plate 6mm at (240, 0, 0) dir (1, 0, 0) len 170mm:
  outline poly [(0, 0), (170, 0), (170, 56), (124, 56), (118, 150), (52, 150), (46, 56), (0, 56)] r=6mm
  cutout circle x=85mm y=110mm dia=34mm
  hole dia=11mm x=26mm y=28mm
  hole dia=11mm x=144mm y=28mm

# 3. U-notched clevis fork bracket with center pin bore + tine anchor holes
member clevis_fork plate 6mm at (450, 0, 0) dir (1, 0, 0) len 160mm:
  outline poly [(0, 0), (160, 0), (160, 128), (110, 128), (110, 74), (50, 74), (50, 128), (0, 128)] r=5mm
  cutout circle x=80mm y=36mm dia=28mm
  hole dia=14mm x=25mm y=102mm
  hole dia=14mm x=135mm y=102mm

# 4. Chamfered triangular structural frame gusset with lightening cutout + jig holes
member frame_gusset plate 6mm at (40, 220, 0) dir (1, 0, 0) len 175mm:
  outline poly [(0, 0), (175, 0), (175, 34), (34, 175), (0, 175)] r=8mm
  cutout circle x=62mm y=62mm dia=46mm
  hole dia=11mm x=136mm y=24mm
  hole dia=11mm x=24mm y=136mm

# 5. Contoured octagonal slotted tie-down flange plate
member tiedown_flange plate 6mm at (270, 230, 0) dir (1, 0, 0) len 190mm:
  outline poly [(24, 0), (166, 0), (190, 28), (190, 82), (166, 110), (24, 110), (0, 82), (0, 28)] r=8mm
  cutout circle x=95mm y=55mm dia=32mm
  slot x=38mm y=55mm len=28mm w=12mm
  slot x=152mm y=55mm len=28mm w=12mm
`,
  },
]);
