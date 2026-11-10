/**
 * Display-component dossier for PL-01 Meridian.
 *
 * This is a design study, not a firearm specification. The copy describes form,
 * material and visual intent only. No working mechanism or assembly procedure is
 * represented by these components.
 */

export const GROUPS = [
  {
    id: 'upper',
    label: 'UPPER ASSEMBLY',
    labelZh: '上部组件',
    short: 'UPPER',
  },
  {
    id: 'lower',
    label: 'LOWER ASSEMBLY',
    labelZh: '下部组件',
    short: 'LOWER',
  },
  {
    id: 'modules',
    label: 'DISPLAY MODULES',
    labelZh: '展示模块',
    short: 'MODULES',
  },
];

export const LAYERS = {
  shell: { label: 'SHELL', labelZh: '外壳层', order: 0 },
  detail: { label: 'DETAIL', labelZh: '装饰层', order: 1 },
  core: { label: 'CORE', labelZh: '内部层', order: 2 },
};

export const PART_SPECS = [
  {
    id: 'slide',
    code: 'PL01-SLD',
    index: 1,
    name: 'Slide Shell',
    nameZh: '滑套外壳',
    group: 'upper',
    layer: 'shell',
    role: 'slide',
    finishLabel: 'Satin titanium',
    mass: '226 g',
    featured: true,
    explode: [0.04, 1.04, 0.02],
    window: [0.0, 0.52],
    description:
      'The primary upper mass of the display object. Longitudinal facets taper into a soft nose chamfer, while a recessed underside channel keeps the silhouette visually light. The surface is finished as satin titanium to catch the strip lights in one continuous highlight.',
    descriptionZh:
      '展示对象的上部主质量。纵向切面收束为柔和的前端倒角，底部隐藏通道使轮廓在视觉上更轻盈；缎面钛处理让灯带形成连续高光。',
  },
  {
    id: 'opticPlate',
    code: 'PL01-OPT',
    index: 2,
    name: 'Optic Plate',
    nameZh: '顶部盖板',
    group: 'upper',
    layer: 'shell',
    role: 'steel',
    finishLabel: 'Bead-blasted steel',
    mass: '34 g',
    explode: [-0.02, 1.62, 0.03],
    window: [0.08, 0.6],
    description:
      'A removable datum plate that sits above the slide shell. Four fasteners align to a shallow machined channel; the surface is left visually unfinished to read as a tooling interface rather than a weapon accessory.',
    descriptionZh:
      '置于滑套上方的可拆基准盖板。四枚紧固件对齐浅槽，表面保留工装感，作为装配基准的视觉界面。',
  },
  {
    id: 'barrelShroud',
    code: 'PL01-BRL',
    index: 3,
    name: 'Fluted Shroud',
    nameZh: '枪管护罩',
    group: 'upper',
    layer: 'shell',
    role: 'slide',
    finishLabel: 'Machined alloy',
    mass: '188 g',
    featured: true,
    explode: [1.2, 0.22, 0.0],
    window: [0.04, 0.56],
    description:
      'A purely decorative fluted shroud. Eight shallow scallops rotate the studio reflection as the camera orbits. The muzzle is a closed display crown with no bore and no internal geometry.',
    descriptionZh:
      '纯装饰性凹槽护罩。八道浅槽随镜头环绕改变反射，枪口为封闭展示冠，无孔道、无内部结构。',
  },
  {
    id: 'frontSight',
    code: 'PL01-FSI',
    index: 4,
    name: 'Front Index',
    nameZh: '前部指标',
    group: 'upper',
    layer: 'detail',
    role: 'steel',
    finishLabel: 'Blackened steel',
    mass: '9 g',
    explode: [0.76, 1.4, 0.02],
    window: [0.24, 0.8],
    description:
      'A wedge-form index with a small brass inlay. Its role is compositional: it terminates the upper line and gives the eye a precise endpoint. It carries no sighting adjustment and is fixed to the display shell.',
    descriptionZh:
      '楔形指标，内嵌小黄铜点。其作用在于收束上部线条并提供视觉终点；不可调节，固定于展示外壳。',
  },
  {
    id: 'rearSight',
    code: 'PL01-RSI',
    index: 5,
    name: 'Rear Index',
    nameZh: '后部指标',
    group: 'upper',
    layer: 'detail',
    role: 'steel',
    finishLabel: 'Blackened steel',
    mass: '12 g',
    explode: [-0.82, 1.5, 0.02],
    window: [0.24, 0.8],
    description:
      'A twin-post notch framed by chamfered walls. The negative space between the posts echoes the trigger guard and the grip channel, tying the upper and lower silhouettes together.',
    descriptionZh:
      '双柱缺口由倒角壁面围合。两柱之间的负空间呼应扳机护圈与握把通道，使上下轮廓形成同一套语言。',
  },
  {
    id: 'ejectionPort',
    code: 'PL01-EJT',
    index: 6,
    name: 'Port Inset',
    nameZh: '侧窗嵌片',
    group: 'upper',
    layer: 'detail',
    role: 'black',
    finishLabel: 'Oxide black',
    mass: '18 g',
    explode: [0.2, 0.8, 0.82],
    window: [0.28, 0.84],
    description:
      'A non-functional inset plate that gives the upper shell its strongest piece of negative space. A brass extractor-form bar is decorative only; it does not move, connect or interface with any mechanism.',
    descriptionZh:
      '非功能性侧窗嵌片，为上部外壳提供最强烈的负空间。黄铜色提取杆仅为装饰，不可移动，也不连接任何机构。',
  },
  {
    id: 'gripShell',
    code: 'PL01-GRP',
    index: 7,
    name: 'Grip Shell',
    nameZh: '握把外壳',
    group: 'lower',
    layer: 'shell',
    role: 'frame',
    finishLabel: 'Technical polymer',
    mass: '156 g',
    featured: true,
    explode: [-0.35, -0.06, 0.0],
    window: [0.03, 0.52],
    description:
      'A polymer shell shaped around a negative-space grip axis. The beavertail rises into a soft crest while the front strap falls away in three shallow grooves. Its outer contour is deliberately continuous: no mechanism is housed within.',
    descriptionZh:
      '围绕负空间握把轴塑造的聚合物外壳。海狸尾形成柔和脊线，前握带以三道浅槽向下收束。外部轮廓保持连续，内部不承载任何机构。',
  },
  {
    id: 'gripPanelL',
    code: 'PL01-PNL',
    index: 8,
    name: 'Grip Panel / L',
    nameZh: '握把饰板 / 左',
    group: 'lower',
    layer: 'shell',
    role: 'panel',
    finishLabel: 'Moulded polymer',
    mass: '22 g',
    explode: [-0.24, 0.05, -0.82],
    window: [0.08, 0.62],
    description:
      'The left textured side panel. A field of fine diamond points is generated as real geometry, not a texture. The panel is mirror-matched to the right side but retains its own fastener pattern.',
    descriptionZh:
      '左侧纹理饰板。细密菱形触点由真实几何生成，而非贴图。与右侧互为镜像，但保留独立紧固件布局。',
  },
  {
    id: 'gripPanelR',
    code: 'PL01-PNR',
    index: 9,
    name: 'Grip Panel / R',
    nameZh: '握把饰板 / 右',
    group: 'lower',
    layer: 'shell',
    role: 'panel',
    finishLabel: 'Moulded polymer',
    mass: '22 g',
    explode: [-0.24, 0.05, 0.82],
    window: [0.08, 0.62],
    description:
      'The right textured side panel. Its diamond field is oriented to catch grazing light from the key fixture, producing a quiet micro-texture that changes as the exploded view rotates.',
    descriptionZh:
      '右侧纹理饰板。菱形纹面朝主光方向布置，在掠射光下形成细微明暗变化，并随爆炸视图旋转而改变。',
  },
  {
    id: 'gripBase',
    code: 'PL01-BAS',
    index: 10,
    name: 'Flared Base',
    nameZh: '外扩底座',
    group: 'lower',
    layer: 'shell',
    role: 'steel',
    finishLabel: 'Brushed steel',
    mass: '64 g',
    explode: [1.08, 0.08, 0.28],
    window: [0.03, 0.52],
    description:
      'A flared base plate that anchors the composition and widens the grip footprint. A thin brass underplate catches a last edge of light beneath the dark polymer body.',
    descriptionZh:
      '外扩底座锚定整体构图，并加宽握把的视觉落脚。薄黄铜底板在深色聚合物下方捕捉最后一层边缘光。',
  },
  {
    id: 'triggerGuard',
    code: 'PL01-TGD',
    index: 11,
    name: 'Guard Loop',
    nameZh: '护圈',
    group: 'lower',
    layer: 'detail',
    role: 'frame',
    finishLabel: 'Technical polymer',
    mass: '31 g',
    featured: true,
    explode: [0.46, -0.42, 0.25],
    window: [0.28, 0.84],
    description:
      'A continuous loop in matte polymer. The guard is a display form that frames an empty volume; the trigger inside it is a fixed sculpture with no linkage. The loop is one of the object’s few uninterrupted curves.',
    descriptionZh:
      '哑光聚合物构成的连续护圈，用于框定一个空无的体量；其内扳机为固定雕塑，无任何联动。护圈是对象上少有的连续曲线之一。',
  },
  {
    id: 'trigger',
    code: 'PL01-TRG',
    index: 12,
    name: 'Trigger Form',
    nameZh: '扳机造型',
    group: 'lower',
    layer: 'detail',
    role: 'steel',
    finishLabel: 'Blackened steel',
    mass: '14 g',
    explode: [0.36, -0.3, 0.3],
    window: [0.3, 0.86],
    description:
      'A curved display blade with a brass centre insert. It is fixed to a display pivot and does not actuate, release or connect to any part of the object. The form exists only to describe tension inside the guard loop.',
    descriptionZh:
      '带黄铜中央嵌片的弧形展示件，固定于展示轴，不驱动、不释放、不连接任何部件。其存在只为描述护圈内部的张力。',
  },
  {
    id: 'accessoryRail',
    code: 'PL01-RAI',
    index: 13,
    name: 'Display Rail',
    nameZh: '展示导轨',
    group: 'lower',
    layer: 'shell',
    role: 'black',
    finishLabel: 'Oxide black',
    mass: '26 g',
    explode: [0.98, -0.04, 0.1],
    window: [0.12, 0.68],
    description:
      'A short display rail with four cross slots. It is an accessory interface in the visual language of precision hardware, with no attachment function. The cross slots are machined as geometry, not decals.',
    descriptionZh:
      '带四道横向槽的短展示导轨。它借用精密硬件的视觉语言，却无任何挂载功能。槽口为真实几何，而非贴花。',
  },
  {
    id: 'slideStop',
    code: 'PL01-LVR',
    index: 14,
    name: 'Control Lever',
    nameZh: '控制杆',
    group: 'lower',
    layer: 'detail',
    role: 'steel',
    finishLabel: 'Blackened steel',
    mass: '16 g',
    explode: [0.06, 0.4, -0.7],
    window: [0.32, 0.88],
    description:
      'A display lever with a knurled thumb pad. Its pivot is a decorative brass cylinder; the lever has no travel. It exists as a small piece of mechanical punctuation on the left flank.',
    descriptionZh:
      '带滚花拇指垫的展示杆，枢轴为装饰黄铜圆柱，杆体无行程。它作为左侧轮廓上的机械标点存在。',
  },
  {
    id: 'takedownPin',
    code: 'PL01-PIN',
    index: 15,
    name: 'Index Pin',
    nameZh: '基准销',
    group: 'lower',
    layer: 'detail',
    role: 'accent',
    finishLabel: 'Brushed brass',
    mass: '8 g',
    explode: [-0.16, 0.3, -0.9],
    window: [0.34, 0.9],
    description:
      'A decorative brass index pin with a machined hex socket. It marks a datum point in the lower assembly and adds a single warm accent to the otherwise cool left flank.',
    descriptionZh:
      '带六角凹槽的装饰黄铜基准销。它在下部组件上标记一个基准点，为偏冷的左侧轮廓加入唯一暖色重音。',
  },
  {
    id: 'fasteners',
    code: 'PL01-FST',
    index: 16,
    name: 'Fastener Set',
    nameZh: '装饰紧固件',
    group: 'lower',
    layer: 'detail',
    role: 'steel',
    finishLabel: 'Hex hardware',
    mass: '6 g',
    explode: [0.4, 0.65, 0.36],
    window: [0.36, 0.92],
    description:
      'Six oversized decorative hex fasteners and their washers. Their heads are modelled as true hex prisms. They hold nothing together; they are the object’s jewellery, tuned to a common 8 mm visual rhythm.',
    descriptionZh:
      '六枚超大装饰六角紧固件及垫圈，头部为真实六棱柱。它们不固定任何东西，只作为对象的“首饰”，统一在 8 mm 的视觉节奏中。',
  },
  {
    id: 'frameChassis',
    code: 'PL01-CHS',
    index: 17,
    name: 'Chassis Spine',
    nameZh: '机架脊梁',
    group: 'lower',
    layer: 'core',
    role: 'steel',
    finishLabel: 'Dark alloy',
    mass: '104 g',
    explode: [0.1, -0.24, 0.0],
    window: [0.52, 1.0],
    description:
      'A skeletonised display chassis visible only in x-ray, section or exploded states. It is a sculpture of rails, rods and a decorative coil. It contains no fire-control group, spring train or connecting geometry.',
    descriptionZh:
      '仅在 X 光、剖面或爆炸状态下可见的骨架化展示机架。它由导轨、杆件与装饰线圈构成，不含击发组件、簧系或连接结构。',
  },
  {
    id: 'harmonicCore',
    code: 'PL01-COR',
    index: 18,
    name: 'Harmonic Core',
    nameZh: '虚构谐振核心',
    group: 'modules',
    layer: 'core',
    role: 'copper',
    finishLabel: 'Copper / sapphire',
    mass: '—',
    featured: true,
    explode: [0.5, 0.35, 0.55],
    window: [0.56, 1.0],
    description:
      'A fictional internal module: stacked copper discs suspended inside a sapphire sleeve. It is pure display sculpture, generated to make the interior legible under x-ray and section views. It has no function and no connection.',
    descriptionZh:
      '虚构内部模块：叠层铜盘悬浮于蓝宝石套筒内。它纯粹为展示而生成，用于在 X 光与剖面视图中提供可读的内部层次，无功能、无连接。',
  },
  {
    id: 'sensorStack',
    code: 'PL01-SEN',
    index: 19,
    name: 'Sensor Stack',
    nameZh: '虚构传感堆栈',
    group: 'modules',
    layer: 'core',
    role: 'glass',
    finishLabel: 'Sapphire / brass',
    mass: '—',
    explode: [0.08, 1.3, 0.3],
    window: [0.6, 1.0],
    description:
      'A second fictional module, tucked into the upper shell. Brass rings and a dark glass capsule describe a sensing stack without specifying one. Like the harmonic core, it is a visual instrument, not a device.',
    descriptionZh:
      '第二枚虚构模块，藏于上部外壳。黄铜环与深色玻璃胶囊描述了一个不具名的传感堆栈；与谐振核心一样，它只是视觉仪器，而非装置。',
  },
];

export const PART_BY_ID = new Map(PART_SPECS.map((part) => [part.id, part]));

export const FEATURED_IDS = PART_SPECS.filter((part) => part.featured).map((part) => part.id);

export function groupFor(id) {
  return GROUPS.find((group) => group.id === id);
}

export function layerFor(id) {
  return LAYERS[id];
}

export function partsInGroup(groupId) {
  return PART_SPECS.filter((part) => part.group === groupId);
}
