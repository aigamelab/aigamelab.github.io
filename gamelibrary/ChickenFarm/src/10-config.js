  const CONFIG = {
    saveKey: 'gugu-farm-wx-v1',
    startCoins: 40,
    startHens: 1,
    startRoosters: 0,
    startFeed: 80,
    startWater: 80,
    baseTroughCap: 100,
    troughCapPerLevel: 50,
    feedRefillAmount: 50,
    waterRefillAmount: 50,
    feedRefillCost: 10,
    waterRefillCost: 6,
    baseLayMs: 8000,
    minLayMs: 2600,
    speedBonusPerLevel: 0.06,
    maxRoosters: 6,
    farmLevelGoals: [0, 15, 40, 90, 160, 260],
    goldenUnlockLevel: 3,
    farmStages: [
      { name: '初级农场', icon: '🌱', requirement: 0, priceBonus: 0, startTiers: [2, 0, 0], reward: '2 只普通母鸡' },
      { name: '中级农场', icon: '🏡', requirement: 5000, priceBonus: 0.35, startTiers: [1, 1, 0], reward: '金蛋孵化 1 只芦花鸡 + 1 只普通母鸡' },
      { name: '高级农场', icon: '🏘️', requirement: 30000, priceBonus: 0.9, startTiers: [1, 0, 1], reward: '金蛋孵化 1 只金羽鸡 + 1 只普通母鸡' },
      { name: '生态农场', icon: '🌳', requirement: 160000, priceBonus: 1.7, startTiers: [1, 1, 1], reward: '金蛋孵化 1 只金羽鸡 + 1 只芦花鸡 + 1 只普通母鸡' },
      { name: '梦想农场', icon: '🏝️', requirement: 900000, priceBonus: 3.2, startTiers: [0, 2, 1], reward: '金蛋孵化 1 只金羽鸡 + 2 只芦花鸡' }
    ],
    ambienceMaxLevel: 10,
    ambienceSpeedPerLevel: 0.04,
    musicUpgradeBase: 60,
    lightUpgradeBase: 60,
    ambienceUpgradeGrowth: 1.6,
    musicUpkeepPerLevel: 0.04,
    lightUpkeepPerLevel: 0.05,
    lightNightBaseFactor: 0.5,
    lightNightBonusPerLevel: 0.05,
    // 狗窝守卫：拦截狐狸 / 老鼠
    guardBaseCost: 180,
    guardCostGrowth: 2.4,
    guardMaxLevel: 3,
    guardBlockPerLevel: 0.4,
    dayLengthMs: 10 * 60 * 1000,
    // 20:00-04:00 睡觉；不开灯的夜晚以 2.5 倍速快进，避免长时间空等。
    nightStartHour: 20,
    nightEndHour: 4,
    nightSleepTimeScale: 2.5,
    daysPerSeason: 2,
    marketFactorMin: 0.85,
    marketFactorMax: 1.25,
    incidentMinDelay: 180000,
    incidentMaxDelay: 360000,
    seasons: [
      { name: '春天', icon: '🌸', production: 1.05, price: 0.95, particle: '🌸' },
      { name: '夏天', icon: '☀️', production: 0.92, price: 1.06, particle: '✨' },
      { name: '秋天', icon: '🍂', production: 1.12, price: 1.0, particle: '🍂' },
      { name: '冬天', icon: '❄️', production: 0.85, price: 1.14, particle: '❄️' }
    ],
    weathers: {
      sunny: { name: '晴朗', icon: '☀️', production: 1.04, price: 1.0, desc: '阳光正好，适合下蛋。' },
      breeze: { name: '春风', icon: '🌬️', production: 1.08, price: 1.0, desc: '暖风吹过，母鸡心情很好。' },
      springRain: { name: '春雨', icon: '🌦️', production: 0.95, price: 1.05, desc: '细雨绵绵，蛋价略微上涨。' },
      coldSnap: { name: '倒春寒', icon: '🌫️', production: 0.85, price: 1.1, desc: '气温骤降，产蛋变慢。' },
      heat: { name: '酷暑', icon: '🔥', production: 0.88, price: 1.08, desc: '天气炎热，蛋价走高。' },
      thunder: { name: '雷阵雨', icon: '⛈️', production: 0.82, price: 1.12, desc: '雷雨压低了产蛋速度。' },
      typhoon: { name: '台风', icon: '🌀', production: 0.7, price: 1.2, desc: '狂风大雨，产蛋大幅下降。' },
      autumnBreeze: { name: '秋高气爽', icon: '🍂', production: 1.15, price: 1.0, desc: '舒服的秋天，母鸡特别勤快。' },
      autumnRain: { name: '秋雨', icon: '🌧️', production: 0.95, price: 1.06, desc: '秋雨绵绵，行情略涨。' },
      frost: { name: '早霜', icon: '❄️', production: 0.82, price: 1.12, desc: '早上结霜，注意给鸡舍保温。' },
      snow: { name: '大雪', icon: '🌨️', production: 0.72, price: 1.2, desc: '大雪封路，鸡蛋更值钱了。' },
      freeze: { name: '寒潮', icon: '🧊', production: 0.65, price: 1.25, desc: '强寒潮来袭，产蛋明显变慢。' },
      sleet: { name: '冻雨', icon: '🌧️', production: 0.8, price: 1.12, desc: '路面结冰，运输成本上涨。' }
    },
    weatherBySeason: [
      ['sunny', 'sunny', 'breeze', 'breeze', 'springRain', 'coldSnap'],
      ['sunny', 'sunny', 'heat', 'thunder', 'thunder', 'typhoon'],
      ['sunny', 'sunny', 'autumnBreeze', 'autumnBreeze', 'autumnRain', 'frost'],
      ['sunny', 'sunny', 'snow', 'snow', 'freeze', 'sleet']
    ],
    incidents: [
      { key: 'fox', name: '狐狸偷蛋', icon: '🦊', type: 'fox', weight: 10 },
      { key: 'rats', name: '老鼠偷粮', icon: '🐭', type: 'rats', weight: 8 },
      { key: 'boom', name: '集市热潮', icon: '📈', production: 1, price: 1.35, duration: 90000, weight: 8, desc: '集市突然热闹起来，蛋价飙升！' },
      { key: 'storm', name: '突发暴雨', icon: '⛈️', production: 0.78, price: 1.12, duration: 80000, weight: 7, desc: '暴雨打乱了鸡舍的节奏。' },
      { key: 'blackout', name: '鸡舍停电', icon: '🔌', production: 0.72, price: 1.0, duration: 70000, weight: 5, desc: '灯光熄灭，母鸡有些不安。' },
      { key: 'tourists', name: '观光团来访', icon: '📸', production: 1.1, price: 1.15, duration: 75000, weight: 6, desc: '游客来参观，蛋价和产蛋都上涨。' }
    ],
    chickenBreeds: [
      { name: '普通母鸡', short: '普通', multiplier: 1, eggValueMultiplier: 1, mergeCost: 0, badge: '' },
      { name: '芦花鸡', short: '芦花', multiplier: 4, eggValueMultiplier: 4, mergeCost: 150, badge: 'Ⅱ' },
      { name: '金羽鸡', short: '金羽', multiplier: 16, eggValueMultiplier: 16, mergeCost: 1500, badge: 'Ⅲ' }
    ],
    boxCapacity: 12,
    boxWaitMs: 4500,
    processingSlots: [
      { key: 'wash', name: '清洗', icon: '🧼', desc: '冲掉蛋壳灰尘，卖相更干净。', unlockCost: 60, upgradeBase: 50, upgradeGrowth: 1.55, bonusPerLevel: 12, x: 0.19 },
      { key: 'certify', name: '认证', icon: '📜', desc: '贴上品质认证标签，收购价更高。', unlockCost: 180, upgradeBase: 120, upgradeGrowth: 1.6, bonusPerLevel: 15, x: 0.36 },
      { key: 'pack', name: '打包', icon: '📦', desc: '装进礼盒，方便运输也更好卖。', unlockCost: 400, upgradeBase: 260, upgradeGrowth: 1.65, bonusPerLevel: 18, x: 0.53 },
      { key: 'cold', name: '冷链', icon: '❄️', desc: '全程冷链保鲜，卖出更高价格。', unlockCost: 900, upgradeBase: 600, upgradeGrowth: 1.7, bonusPerLevel: 22, x: 0.70 }
    ],
    lifePointsPerBonus: 10,
    lifeCategories: [
      {
        key: 'house', name: '房产', icon: '🏠', desc: '从奶油小屋一路住进梦想庄园。',
        items: [
          { name: '奶油小屋', icon: '🏡', cost: 400, points: 4, flavor: '窗沿上总停着两只偷看蛋的麻雀。' },
          { name: '木屋小院', icon: '🛖', cost: 1800, points: 7, flavor: '原木的香气混着鸡饲料的味道。' },
          { name: '花园别墅', icon: '🏘️', cost: 8000, points: 12, flavor: '院子里种满了鸡群爱啄的三叶草。' },
          { name: '湖畔别墅', icon: '🏞️', cost: 35000, points: 18, flavor: '清晨的湖雾会让母鸡多睡十分钟。' },
          { name: '山顶豪宅', icon: '🏔️', cost: 150000, points: 25, flavor: '在这里下的蛋，个头都格外自信。' },
          { name: '私人庄园', icon: '🏰', cost: 650000, points: 34, flavor: '庄园大门上刻着一只骄傲的母鸡。' },
          { name: '云顶公馆', icon: '🌇', cost: 3000000, points: 44, flavor: '云端产房，连蛋黄都像日出。' },
          { name: '梦想岛屿', icon: '🏝️', cost: 15000000, points: 55, flavor: '整座岛都是鸡群的阳光浴场。' }
        ]
      },
      {
        key: 'car', name: '座驾', icon: '🚗', desc: '从代步小电驴升级到星空超跑。',
        items: [
          { name: '小电驴', icon: '🛵', cost: 260, points: 3, flavor: '后座加了个竹筐，专门装鸡蛋。' },
          { name: '二手小车', icon: '🚗', cost: 1200, points: 6, flavor: '喇叭一响，母鸡们列队围观。' },
          { name: '家用轿车', icon: '🚙', cost: 6000, points: 10, flavor: '后备箱永远备着一袋应急饲料。' },
          { name: '越野车', icon: '🚙', cost: 28000, points: 15, flavor: '能开进山里收最野的土鸡蛋。' },
          { name: '复古跑车', icon: '🏎️', cost: 120000, points: 22, flavor: '引擎声会让公鸡骄傲地打鸣。' },
          { name: '星空超跑', icon: '🚘', cost: 600000, points: 30, flavor: '车顶涂了夜光漆，像把星空开回家。' }
        ]
      },
      {
        key: 'rv', name: '房车', icon: '🚐', desc: '把家带上路，去看更远的风景。',
        items: [
          { name: '露营帐篷', icon: '⛺', cost: 600, points: 5, flavor: '鸡群总想钻进帐篷里过夜。' },
          { name: '拖挂房车', icon: '🚐', cost: 3000, points: 9, flavor: '周末拉着鸡群去看海。' },
          { name: '自行式房车', icon: '🚐', cost: 15000, points: 14, flavor: '移动鸡舍，走到哪下到哪。' },
          { name: '越野房车', icon: '🚍', cost: 80000, points: 21, flavor: '翻山越岭去采购最好的谷物。' },
          { name: '豪华房车', icon: '🚌', cost: 400000, points: 30, flavor: '车里有恒温蛋舱，比鸡舍还舒服。' }
        ]
      },
      {
        key: 'furniture', name: '家具', icon: '🛋️', desc: '把小日子布置得舒舒服服。',
        items: [
          { name: '藤编摇椅', icon: '🪑', cost: 120, points: 2, flavor: '摇椅吱呀一响，母鸡就围过来午睡。' },
          { name: '实木餐桌', icon: '🪵', cost: 500, points: 4, flavor: '桌上永远摆着一篮刚捡的蛋。' },
          { name: '柔软大沙发', icon: '🛋️', cost: 2000, points: 6, flavor: '鸡群认证的最舒服打盹位。' },
          { name: '落地钢琴', icon: '🎹', cost: 8000, points: 10, flavor: '傍晚弹一曲，母鸡下蛋更勤快。' },
          { name: '壁炉', icon: '🔥', cost: 30000, points: 14, flavor: '冬天的夜晚，鸡群挤在炉边打盹。' },
          { name: '水疗浴缸', icon: '🛁', cost: 120000, points: 20, flavor: '给辛苦下蛋的母鸡泡个温水澡。' },
          { name: '星空天窗', icon: '🌌', cost: 450000, points: 28, flavor: '躺着数星星，数到第三颗蛋掉下来。' }
        ]
      },
      {
        key: 'collectible', name: '收藏品', icon: '🏺', desc: '把一路赚到的故事摆进收藏柜。',
        items: [
          { name: '金蛋摆件', icon: '🥚', cost: 800, points: 6, flavor: '纪念第一枚金蛋，闪闪发光。' },
          { name: '古董唱片机', icon: '📻', cost: 4000, points: 10, flavor: '转起来有沙沙的旧时光。' },
          { name: '风景油画', icon: '🖼️', cost: 18000, points: 15, flavor: '画的是农场最丰收的那个秋天。' },
          { name: '机械座钟', icon: '🕰️', cost: 75000, points: 21, flavor: '整点报时，母鸡们会跟着点头。' },
          { name: '宝石标本', icon: '💎', cost: 300000, points: 28, flavor: '传说能带来一整年的好运蛋。' },
          { name: '陨石切片', icon: '☄️', cost: 1200000, points: 36, flavor: '来自外太空，母鸡说蛋壳也是圆的。' },
          { name: '皇冠陈列', icon: '👑', cost: 5000000, points: 46, flavor: '给鸡中之王加冕用的。' },
          { name: '恐龙化石', icon: '🦖', cost: 20000000, points: 60, flavor: '鸡的远古亲戚，说不定也会下蛋。' }
        ]
      }
    ],
    baseEggPrice: 2,
    eggPricePerLevel: 1,
    goldenChanceBase: 0.03,
    goldenChancePerLevel: 0.01,
    goldenChanceCap: 0.25,
    goldenMultiplier: 5,
    henBaseCost: 30,
    henCostGrowth: 1.23,
    roosterBaseCost: 120,
    roosterCostGrowth: 1.8,
    roosterBaseInterval: 90000,
    incubatorCost: 30,
    incubatorMs: 45000,
    eggPriceUpgradeBase: 45,
    eggPriceUpgradeGrowth: 1.55,
    goldenUpgradeBase: 75,
    goldenUpgradeGrowth: 1.6,
    troughUpgradeBase: 45,
    troughUpgradeGrowth: 1.55,
    topBeltBaseCost: 60,
    bottomBeltBaseCost: 100,
    beltCostGrowth: 1.9,
    topBeltBaseSpeed: 0.026,
    bottomBeltBaseSpeed: 0.019,
    beltSpeedGrowth: 1.42,
    eggGravity: 1.9,
    eggBounce: 0.3,
    feedPipeUpgradeBase: 40,
    waterPipeUpgradeBase: 40,
    pipeUpgradeGrowth: 1.6,
    pipeBaseMaxRate: 0.4,
    pipeMaxRateGrowth: 1.5,
    pipeRateStep: 0.1,
    feedAutoUnitCost: 0.2,
    waterAutoUnitCost: 0.12,
    saveEveryMs: 5000,
    // 离线收益：前 8 小时全额，8-12 小时按 50% 结算，12 小时封顶
    offlineMaxMs: 12 * 60 * 60 * 1000,
    offlineFullMs: 8 * 60 * 60 * 1000,
    offlineHalfFactor: 0.5,
    offlineMinGapMs: 30 * 1000,
    offlineFloorEggCap: 80,
    // 新手让利：开张前 10 枚蛋 3 倍价，第一只新母鸡半价，首次升价免费
    newbieSalesCount: 10,
    newbieSalesMultiplier: 3,
    starterNames: ['咕咕', '豆豆', '花花', '黄黄', '米粒', '团子'],
    // 生活收藏：每类首件 +1%，集齐 +3%，再叠加每 10 点 +1%
    lifeFirstItemBonus: 1,
    lifeCompleteBonus: 3,
    // 村民订单与口碑
    orderSlots: 3,
    reputationLevels: [0, 3, 8, 15, 25, 40],
    reputationNames: ['新面孔', '熟客', '好口碑', '镇上红人', '农场明星', '传奇庄园'],
    reputationBonusPerLevel: 0.5,
    // 阶段传承：每只荣誉母鸡 +1% 蛋价，最多 +5%
    honorBonusPerHen: 1,
    honorBonusCap: 5,
    // 渐进解锁：累计产蛋数
    unlocks: {
      rooster: 15,
      merge: 40,
      topBelt: 60,
      processing: 100,
      bottomBelt: 140,
      guard: 180,
      life: 250
    },
    unlockInfo: {
      rooster: { name: '公鸡', icon: '🐓', desc: '公鸡会定时带来新的小鸡。' },
      merge: { name: '二合一', icon: '🧬', desc: '两只同阶母鸡合成更高阶，蛋值大幅提升。' },
      topBelt: { name: '上层传送带', icon: '⚙️', desc: '鸡蛋会自己滚进落蛋口，不用再一枚枚点。' },
      processing: { name: '加工线', icon: '🧪', desc: '清洗、认证、打包、冷链，让每枚蛋卖得更贵。' },
      bottomBelt: { name: '下层传送带', icon: '⚙️', desc: '鸡蛋会自己送进卖蛋机，下线也能继续赚。' },
      guard: { name: '狗窝守卫', icon: '🐶', desc: '狐狸和老鼠来的时候，狗狗会替你拦住它们。' },
      life: { name: '农庄生活', icon: '🏡', desc: '推镜进入农庄，收藏房产、家具和故事。' }
    },
    // 渐进开放：老 unlocks 仅用于旧存档迁移，新存档走 progression
    progressionVersion: 3,
    pipeDefaultRate: 0.4,
    progression: {
      version: 3,
      stages: [
        {
          id: 'topBelt', order: 10, type: 'core', title: '上层传送带',
          features: ['topBelt'], action: 'build', build: 'topBelt', cost: 60,
          minPlayMs: 120000, requires: [], requiresBuilt: [],
          trigger: { manualCollected: 22, manualSold: 8, coins: 60 },
          cardDesc: '你把蛋捡得腰都酸了。邻居拖来一卷旧传送带——装上它，鸡蛋会自己滚进接蛋窝。',
          goalText: '手工收蛋 22 · 手工卖蛋 8'
        },
        {
          id: 'bottomBelt', order: 20, type: 'core', title: '下层传送带',
          features: ['bottomBelt'], action: 'build', build: 'bottomBelt', cost: 100,
          minPlayMs: 300000, requires: ['topBelt'], requiresBuilt: ['topBelt'],
          trigger: { manualSold: 35, coins: 100 },
          cardDesc: '卖蛋点到手酸？把下层带接上，鸡蛋自己送进卖蛋机。',
          goalText: '手工卖蛋 35'
        },
        {
          id: 'pipes', order: 30, type: 'side', title: '自动补料补水',
          features: ['feedPipe', 'waterPipe'], action: 'build', build: 'pipes', cost: 80,
          minPlayMs: 180000, requires: ['topBelt'], requiresBuilt: ['topBelt'],
          trigger: { any: [{ lowStock: 0.3 }, { refills: 1 }], coins: 80 },
          cardDesc: '总跑补料太麻烦，给投喂机接上管道，自动补料补水。',
          goalText: '补一次料或水'
        },
        {
          id: 'wash', order: 40, type: 'core', title: '清洗站',
          features: ['processing0'], action: 'build', build: 'processing0', cost: 60,
          minPlayMs: 420000, requires: ['bottomBelt'], requiresBuilt: ['bottomBelt'],
          trigger: { autoSold: 25, coins: 60 },
          cardDesc: '收购商说，洗干净的蛋能卖更贵。',
          goalText: '自动卖出 25 枚蛋'
        },
        {
          id: 'orders', order: 50, type: 'core', title: '村民订单',
          features: ['orders'], action: 'openOrders', cost: 0,
          minPlayMs: 480000, requires: ['wash'], requiresBuilt: ['processing0'],
          trigger: {},
          cardDesc: '村民听说你的农场能自动送货了，订单来了。',
          goalText: '打开订单板'
        },
        {
          id: 'rooster', order: 60, type: 'core', title: '公鸡',
          features: ['rooster'], action: 'build', build: 'rooster', cost: 100,
          minPlayMs: 600000, requires: ['orders'], requiresBuilt: ['bottomBelt'],
          trigger: { ordersDone: 1, coins: 100 },
          cardDesc: '鸡群该壮大了，养只公鸡吧。',
          goalText: '完成 1 单订单'
        },
        {
          id: 'life', order: 70, type: 'core', title: '农庄生活',
          features: ['life'], action: 'openHome', cost: 0,
          minPlayMs: 0, requires: ['orders'], requiresBuilt: ['bottomBelt'],
          trigger: { dayNumber: 2, totalEggs: 200 },
          cardDesc: '攒够蛋了，去看看远处的农庄吧。',
          goalText: '第 2 天 · 累计 300 枚蛋'
        },
        {
          id: 'guard', order: 80, type: 'core', title: '狗窝守卫',
          features: ['guard'], action: 'build', build: 'guard', cost: 180,
          minPlayMs: 0, requires: ['life'], requiresBuilt: [],
          trigger: { foxSeen: 1, coins: 180 },
          cardDesc: '狐狸来过了。养只狗看着农场吧。',
          goalText: '等狐狸出现'
        },
        {
          id: 'certify', order: 90, type: 'side', title: '认证站',
          features: ['processing1'], action: 'build', build: 'processing1', cost: 180,
          minPlayMs: 720000, requires: ['wash'], requiresBuilt: ['processing0'],
          trigger: { autoSold: 70, coins: 180 },
          cardDesc: '贴上认证标签，收购价再涨一截。', goalText: '自动卖出 70 枚蛋'
        },
        {
          id: 'merge', order: 100, type: 'side', title: '二合一',
          features: ['merge'], action: 'openCoop', cost: 150,
          minPlayMs: 780000, requires: ['rooster'], requiresBuilt: ['rooster'],
          trigger: { hens: 3, coins: 150 },
          cardDesc: '两只同阶母鸡可以合成更值钱的品种。', goalText: '凑齐 3 只鸡'
        },
        {
          id: 'golden', order: 110, type: 'side', title: '金蛋',
          features: ['golden'], action: 'auto', cost: 0,
          minPlayMs: 900000, requires: ['merge'], requiresBuilt: [],
          trigger: { totalEggs: 250 },
          cardDesc: '母鸡有机会下出价值 ×5 的金蛋。', goalText: '累计 250 枚蛋'
        },
        {
          id: 'pack', order: 120, type: 'side', title: '打包站',
          features: ['processing2'], action: 'build', build: 'processing2', cost: 400,
          minPlayMs: 900000, requires: ['certify'], requiresBuilt: ['processing1'],
          trigger: { autoSold: 150, coins: 400 },
          cardDesc: '鸡蛋装进礼盒，卖相更好。', goalText: '自动卖出 150 枚蛋'
        },
        {
          id: 'cold', order: 130, type: 'side', title: '冷链',
          features: ['processing3'], action: 'build', build: 'processing3', cost: 900,
          minPlayMs: 1200000, requires: ['pack'], requiresBuilt: ['processing2'],
          trigger: { autoSold: 300, coins: 900 },
          cardDesc: '最后一站：冷链，把价格拉满。', goalText: '自动卖出 300 枚蛋'
        },
        {
          id: 'light', order: 140, type: 'side', title: '暖光灯',
          features: ['light'], action: 'build', build: 'light', cost: 60,
          minPlayMs: 840000, requires: [], requiresBuilt: [],
          trigger: { dayNumber: 2, coins: 60 },
          cardDesc: '天要黑了，把路灯点上，母鸡晚上也能继续下蛋。', goalText: '第 2 天买一盏灯'
        },
        {
          id: 'music', order: 150, type: 'side', title: '留声机',
          features: ['music'], action: 'build', build: 'music', cost: 60,
          minPlayMs: 720000, requires: ['orders'], requiresBuilt: [],
          trigger: { coins: 60 },
          cardDesc: '给农场一点声音，母鸡下蛋更有节奏。', goalText: '订单开放后'
        },
        {
          id: 'daily', order: 160, type: 'meta', title: '每日清单 / 签到',
          features: ['daily', 'login'], action: 'openDaily', cost: 0,
          minPlayMs: 0, requires: ['orders'], requiresBuilt: [],
          trigger: { bootCount: 2 },
          cardDesc: '每天回来看看，有今日清单和签到礼物。', goalText: '第二次进入游戏'
        }
      ],
      meta: [
        { features: ['world'], after: 'topBelt' },
        { features: ['milestones'], after: 'orders' },
        { features: ['decor'], after: 'orders' },
        { features: ['friends', 'photo', 'postcard', 'diary'], after: 'life' },
        { features: ['legacy'], after: 'life' }
      ]
    },
    // 可选激励视频：填入微信广告位 ID 后，离线木箱会出现「看视频双倍」
    rewardedAdUnitId: '',
    // 7 天签到
    loginRewards: [
      { coins: 30 },
      { coins: 50 },
      { golden: 1 },
      { coins: 80 },
      { coins: 120 },
      { golden: 1 },
      { coins: 300, golden: 1 }
    ],
    loginCycleDays: 7,
    // 装饰自定义：每种第 0 项默认解锁，后面靠口碑/订单/收藏/传承解锁
    decor: {
      fence: [
        { name: '原木栅栏', icon: '🪵', style: 'wood', requirement: null },
        { name: '白栅栏', icon: '🤍', style: 'white', requirement: { type: 'orders', value: 5, text: '完成 5 单订单' } },
        { name: '花藤栅栏', icon: '🌸', style: 'flower', requirement: { type: 'life', value: 8, text: '收藏 8 件生活物品' } }
      ],
      path: [
        { name: '泥土小路', icon: '🟫', style: 'dirt', requirement: null },
        { name: '石板路', icon: '🪨', style: 'stone', requirement: { type: 'unlock', key: 'processing', text: '解锁加工线' } },
        { name: '花径', icon: '🌼', style: 'flower', requirement: { type: 'life', value: 4, text: '收藏 4 件生活物品' } }
      ],
      roof: [
        { name: '红瓦屋顶', icon: '🟥', style: 'red', requirement: null },
        { name: '蓝瓦屋顶', icon: '🟦', style: 'blue', requirement: { type: 'reputation', value: 8, text: '口碑达到 Lv.2' } },
        { name: '茅草屋顶', icon: '🟨', style: 'straw', requirement: { type: 'orders', value: 15, text: '完成 15 单订单' } }
      ],
      lamp: [
        { name: '暖黄灯光', icon: '🟡', style: 'warm', requirement: null },
        { name: '月白灯光', icon: '⚪', style: 'moon', requirement: { type: 'postcards', value: 1, text: '完成 1 次农场传承' } },
        { name: '粉霞灯光', icon: '🩷', style: 'pink', requirement: { type: 'loginTotal', value: 7, text: '累计签到 7 天' } }
      ]
    }
  };

