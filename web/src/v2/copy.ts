import { useI18n } from "@/i18n";

export interface V2Copy {
  brandTag: string;
  nav: {
    pulse: string;
    explore: string;
    trends: string;
    login: string;
    handbook: string;
  };
  search: {
    trigger: string;
    placeholder: string;
    empty: string;
    users: string;
    pools: string;
    partitions: string;
    jobs: string;
    nodes: string;
    actions: string;
    navigate: string;
  };
  identity: {
    myId: string;
    setTitle: string;
    placeholder: string;
    hint: string;
    clear: string;
    save: string;
    setAsMe: string;
    isYou: string;
    myStrip: string;
    runningN: string;
    pendingN: string;
    nextEst: string;
    noneActive: string;
    viewMine: string;
  };
  advisor: {
    title: string;
    subtitle: string;
    presets: {
      gpu1: string;
      gpu2: string;
      gpu4: string;
      cpuQuick: string;
      cpu32: string;
      highMem: string;
    };
    modeInteractive: string;
    modeBatch: string;
    walltime: string;
    wallMax: string;
    fineTune: string;
    coresOpt: string;
    memOpt: string;
    autoPinNote: string;
    pinnedInteractiveNote: string;
    ptyTip: string;
    startsNow: string;
    backfillGap: string;
    memBypass: string;
    queues: string;
    maint: string;
    freeOf: string;
    nextIn: string;
    medianWait: string;
    noMedian: string;
    selected: string;
    inspectPool: string;
    allHealthy: string;
  };
  matrix: {
    gpuHeading: string;
    cpuHeading: string;
    statusReady: string;
    statusBusy: string;
    statusHeld: string;
    statusMaint: string;
    inspect: string;
    freesIn: string;
    gpuUsed: string;
    coresFree: string;
    running: string;
    queued: string;
    outsideLabel: string;
  };
  activity: {
    releaseTitle: string;
    releaseHint: string;
    tabGpu: string;
    tabCpu: string;
    tabAll: string;
    batchCollapsed: string;
    noReleases: string;
    queueTitle: string;
    tabActive: string;
    tabAllBlocked: string;
    blockedBadge: string;
    colPartition: string;
    colWaiting: string;
    colOldest: string;
    colMedian90d: string;
    colReason: string;
    noActiveQueue: string;
  };
  atlas: {
    title: string;
    subtitle: string;
    clickHint: string;
    healthyBar: string;
    nodesCount: string;
  };
  inspector: {
    poolTitle: string;
    userTitle: string;
    tabLive: string;
    tabBuilder: string;
    allocationMap: string;
    endingSoonest: string;
    pendingQueue: string;
    searchJobs: string;
    noRunning: string;
    noPending: string;
    runningJobs: string;
    pendingJobs: string;
    filterInExplorer: string;
    partitionLabel: string;
    layoutLabel: string;
    nodesLabel: string;
    coresLabel: string;
    memLabel: string;
    timeLabel: string;
    scriptLabel: string;
    licenseLabel: string;
    ptySwitch: string;
    ptyRestore: string;
    policyNotes: string;
  };
  explorer: {
    tabJobs: string;
    tabNodes: string;
    tabPartitions: string;
    searchPlaceholder: string;
    mineOnly: string;
    allPools: string;
    allStates: string;
    runningOnly: string;
    pendingOnly: string;
    nodeMatrix: string;
    nodeTable: string;
    msCollapsed: string;
    jobDetails: string;
    expandMs: string;
    hideMs: string;
    licenses: string;
  };
  trends: {
    title: string;
    subtitle: string;
    dailyPattern: string;
    waitDist: string;
    weeklyLoad: string;
    submitHeatmap: string;
    outcomes: string;
    weekday: string;
    weekend: string;
    bestWindow: string;
    startWithin1h: string;
    backfilling: string;
    unavailable: string;
  };
  login: {
    recommended: string;
    offline: string;
    loadPerCore: string;
    cpuBusy: string;
    iowait: string;
    memory: string;
    swap: string;
    disks: string;
    history24h: string;
    topProc: string;
    topUsers: string;
    notConfigured: string;
  };
  handbook: {
    tabSsh: string;
    tabSlurm: string;
    tabContainers: string;
    tabAbout: string;
    loadSources: string;
    loadingSources: string;
  };
  switcher: {
    byAgy: string;
    classic: string;
    classicTitle: string;
  };
  workbench: {
    title: string;
    subtitle: string;
    scopeGpu: string;
    scopeCpu: string;
    filterAll: string;
    filterMultiGpu: string;
    filterHighMem: string;
    partitionSpectrum: string;
    tunerTitle: string;
    resetDefaults: string;
    openLivePool: string;
    linkedDefault: string;
    customMem: string;
    pinnedSalloc: string;
    whereToRun: string;
    whereBody: string;
    openHandbook: string;
    strandedToggle: string;
    tuneAction: string;
    liveAction: string;
    msToggle: string;
    startsNowLegend: string;
    queuesLegend: string;
    defaultLegend: string;
    noPartitions: string;
  };
}

const EN: V2Copy = {
  brandTag: "Telemetry Workbench",
  nav: {
    pulse: "Pulse",
    explore: "Explorer",
    trends: "Trends",
    login: "Login",
    handbook: "Handbook",
  },
  search: {
    trigger: "Search",
    placeholder: "Search users, job IDs, nodes, partitions, or pages…",
    empty: "No matching resources or commands.",
    users: "Active users",
    pools: "Hardware pools",
    partitions: "Partitions",
    jobs: "Jobs",
    nodes: "Nodes",
    actions: "Quick actions",
    navigate: "Pages",
  },
  identity: {
    myId: "My ID",
    setTitle: "Your cluster username (stored locally)",
    placeholder: "e.g. s2510xxx",
    hint: "Highlights your jobs & occupancy across every view. Never leaves your browser.",
    clear: "Clear",
    save: "Apply",
    setAsMe: "Pin as My ID",
    isYou: "You",
    myStrip: "Your cluster activity",
    runningN: "{n} running",
    pendingN: "{n} queued",
    nextEst: "next est. {t}",
    noneActive: "No active or queued jobs right now",
    viewMine: "Open my jobs →",
  },
  advisor: {
    title: "Can I run now?",
    subtitle: "Live Slurm policy & backfill simulation across all pools",
    presets: {
      gpu1: "1× GPU",
      gpu2: "2× GPU",
      gpu4: "4× Multi-GPU",
      cpuQuick: "Quick CPU test",
      cpu32: "32-core CPU",
      highMem: "High RAM (1TB+)",
    },
    modeInteractive: "Interactive (salloc)",
    modeBatch: "Batch (sbatch)",
    walltime: "Walltime",
    wallMax: "Max",
    fineTune: "Fine-tune flags",
    coresOpt: "Cores (-n/-c)",
    memOpt: "Memory (--mem)",
    autoPinNote: "Auto-pinned to -n {n} to prevent multi-node memory overflow",
    pinnedInteractiveNote: "Interactive salloc walltime pinned to {wall} by submit plugin",
    ptyTip: "Switch to PTY gap recipe (-t {t}) to fit backfill window",
    startsNow: "Starts now",
    backfillGap: "Backfill gap",
    memBypass: "--mem bypass",
    queues: "Queues",
    maint: "Maintenance",
    freeOf: "{free}/{total} free",
    nextIn: "Next frees {t}",
    medianWait: "90d median {t}",
    noMedian: "No 90d wait data",
    selected: "Selected",
    inspectPool: "Inspect pool",
    allHealthy: "All nodes healthy",
  },
  matrix: {
    gpuHeading: "GPU Compute Pools",
    cpuHeading: "CPU & Memory Pools",
    statusReady: "Available",
    statusBusy: "Fully allocated",
    statusHeld: "Constrained / Held",
    statusMaint: "Maintenance",
    inspect: "Inspect",
    freesIn: "Frees {t}",
    gpuUsed: "{used}/{total} GPUs allocated",
    coresFree: "{free} cores ready",
    running: "running",
    queued: "queued",
    outsideLabel: "External to Slurm",
  },
  activity: {
    releaseTitle: "Release Radar",
    releaseHint: "Soonest completing allocations",
    tabGpu: "GPU",
    tabCpu: "CPU",
    tabAll: "All",
    batchCollapsed: "×{n}",
    noReleases: "No ending allocations in this view",
    queueTitle: "Queue Intelligence",
    tabActive: "Active queue",
    tabAllBlocked: "All incl. held",
    blockedBadge: "{n} held/dep",
    colPartition: "Partition",
    colWaiting: "Waiting",
    colOldest: "Longest active",
    colMedian90d: "90d p50",
    colReason: "Primary reason",
    noActiveQueue: "No active resource waits",
  },
  atlas: {
    title: "Occupancy Atlas",
    subtitle: "Capacity held per user across GPU & CPU pools",
    clickHint: "Click any user tile to inspect jobs",
    healthyBar: "All {n} compute nodes healthy",
    nodesCount: "{n} nodes",
  },
  inspector: {
    poolTitle: "Pool Inspector",
    userTitle: "User Inspector",
    tabLive: "Live Allocation",
    tabBuilder: "Command Builder",
    allocationMap: "Hardware occupancy",
    endingSoonest: "Ending soonest",
    pendingQueue: "Pending in pool",
    searchJobs: "Filter by user, job ID, or partition…",
    noRunning: "No running jobs in this pool",
    noPending: "No pending jobs in this pool",
    runningJobs: "Running jobs",
    pendingJobs: "Pending jobs",
    filterInExplorer: "Open in Explorer",
    partitionLabel: "Partition",
    layoutLabel: "GPU layout",
    nodesLabel: "Nodes (-N)",
    coresLabel: "Cores",
    memLabel: "Memory (--mem)",
    timeLabel: "Time (-t)",
    scriptLabel: "Script",
    licenseLabel: "License (-L)",
    ptySwitch: "Use backfill PTY recipe",
    ptyRestore: "Restore plain salloc",
    policyNotes: "Partition limits & defaults",
  },
  explorer: {
    tabJobs: "Jobs",
    tabNodes: "Nodes",
    tabPartitions: "Partitions & Policy",
    searchPlaceholder: "Filter by ID, user, node, partition, or reason…",
    mineOnly: "Mine only",
    allPools: "All pools",
    allStates: "All states",
    runningOnly: "Running",
    pendingOnly: "Pending",
    nodeMatrix: "Node Matrix",
    nodeTable: "Node Telemetry Table",
    msCollapsed: "Materials Studio partitions ({n}) — license-restricted",
    jobDetails: "Job parameters",
    expandMs: "Show Materials Studio",
    hideMs: "Hide Materials Studio",
    licenses: "Cluster licenses",
  },
  trends: {
    title: "90-Day Cluster Trends",
    subtitle: "Historical utilization, wait times, and hourly availability windows",
    dailyPattern: "24h Free Capacity Pattern",
    waitDist: "Wait-Time Distribution by Partition",
    weeklyLoad: "Weekly Utilization & Active Users",
    submitHeatmap: "Submission Cadence (Day × Hour)",
    outcomes: "Job Outcomes & Concentration",
    weekday: "Weekday",
    weekend: "Weekend",
    bestWindow: "Quietest 4h window",
    startWithin1h: "Starts ≤ 1h",
    backfilling: "Analytics cache is backfilling history…",
    unavailable: "Analytics history is currently unavailable.",
  },
  login: {
    recommended: "Lighter · Recommended",
    offline: "Unreachable",
    loadPerCore: "Load / core",
    cpuBusy: "CPU busy",
    iowait: "I/O wait",
    memory: "Memory",
    swap: "Swap",
    disks: "Filesystems",
    history24h: "24h Load Trend",
    topProc: "Top Processes",
    topUsers: "Top Users",
    notConfigured: "Login-node telemetry is not configured on this instance.",
  },
  handbook: {
    tabSsh: "SSH & Setup",
    tabSlurm: "Slurm Guide",
    tabContainers: "Containers",
    tabAbout: "About & Policy Source",
    loadSources: "Load raw Slurm policy & verification report",
    loadingSources: "Loading policy source…",
  },
  switcher: {
    byAgy: "by agy",
    classic: "Classic UI",
    classicTitle: "Switch back to the classic UI",
  },
  workbench: {
    title: "Dispatch Workbench",
    subtitle: "Live feasibility across every partition · dual-zone parameter tuning",
    scopeGpu: "GPU Partitions",
    scopeCpu: "CPU & High-RAM",
    filterAll: "All",
    filterMultiGpu: "Multi-GPU",
    filterHighMem: "High-RAM (1TB+)",
    partitionSpectrum: "Partition Feasibility Spectrum",
    tunerTitle: "Parameter Tuner",
    resetDefaults: "Reset defaults",
    openLivePool: "Live pool",
    linkedDefault: "Auto × cores",
    customMem: "Custom",
    pinnedSalloc: "salloc pinned {wall}",
    whereToRun: "Where to run?",
    whereBody: "Run this command in your SSH terminal on a login node.",
    openHandbook: "SSH setup guide",
    strandedToggle: "Why idle GPUs cannot fit ({n} nodes)",
    tuneAction: "Tune request",
    liveAction: "Live usage",
    msToggle: "Materials Studio ({n})",
    startsNowLegend: "Starts now",
    queuesLegend: "Allowed (queues)",
    defaultLegend: "Default",
    noPartitions: "No partitions match this filter.",
  },
};

const ZH: V2Copy = {
  brandTag: "实时调度工作台",
  nav: {
    pulse: "实时脉搏",
    explore: "资源浏览",
    trends: "历史趋势",
    login: "登录节点",
    handbook: "使用手册",
  },
  search: {
    trigger: "搜索",
    placeholder: "搜索用户名、作业 ID、节点、分区或页面…",
    empty: "没有匹配的资源或命令。",
    users: "活跃用户",
    pools: "计算池",
    partitions: "分区",
    jobs: "作业",
    nodes: "节点",
    actions: "快捷操作",
    navigate: "页面跳转",
  },
  identity: {
    myId: "我的账号",
    setTitle: "设置你的集群用户名（仅存本地）",
    placeholder: "例如 s2510xxx",
    hint: "在所有视图中高亮你自己的作业与资源占用，不会上传任何数据。",
    clear: "清除",
    save: "应用",
    setAsMe: "设为我的账号",
    isYou: "我",
    myStrip: "我的集群动态",
    runningN: "{n} 运行中",
    pendingN: "{n} 排队中",
    nextEst: "预计启动 {t}",
    noneActive: "当前没有运行中或排队中的作业",
    viewMine: "查看我的作业 →",
  },
  advisor: {
    title: "我现在能跑什么？",
    subtitle: "基于实时 Slurm 策略与回填窗口的智能任务向导",
    presets: {
      gpu1: "单卡 GPU",
      gpu2: "双卡 GPU",
      gpu4: "4卡多节点",
      cpuQuick: "短 CPU 测试",
      cpu32: "32核 CPU",
      highMem: "超大内存 (1TB+)",
    },
    modeInteractive: "交互式 (salloc)",
    modeBatch: "批处理 (sbatch)",
    walltime: "运行时长",
    wallMax: "最长",
    fineTune: "微调参数",
    coresOpt: "核数 (-n/-c)",
    memOpt: "内存 (--mem)",
    autoPinNote: "已自动附带 -n {n}，防止默认内存配置溢出单节点",
    pinnedInteractiveNote: "交互式 salloc 时长被提交插件固定为 {wall}",
    ptyTip: "改用 PTY 回填配方 (-t {t}) 可钻入空档直接启动",
    startsNow: "可立即启动",
    backfillGap: "可回填启动",
    memBypass: "降内存可启动",
    queues: "需要排队",
    maint: "维护中",
    freeOf: "{free}/{total} 可用",
    nextIn: "最快 {t} 释放",
    medianWait: "90天中位等待 {t}",
    noMedian: "暂无 90 天等待数据",
    selected: "已选中",
    inspectPool: "查看池详情",
    allHealthy: "全部节点正常",
  },
  matrix: {
    gpuHeading: "GPU 计算池",
    cpuHeading: "CPU 与大内存池",
    statusReady: "有空闲可用",
    statusBusy: "运行满载中",
    statusHeld: "受限 / 调度保留",
    statusMaint: "维护中",
    inspect: "详情",
    freesIn: "{t} 释放",
    gpuUsed: "已占用 {used}/{total} 卡",
    coresFree: "{free} 核可用",
    running: "运行中",
    queued: "排队中",
    outsideLabel: "独立于 Slurm",
  },
  activity: {
    releaseTitle: "释放雷达",
    releaseHint: "即将结束并释放资源的作业",
    tabGpu: "GPU",
    tabCpu: "CPU",
    tabAll: "全部",
    batchCollapsed: "×{n}",
    noReleases: "该分类下暂无即将结束的作业",
    queueTitle: "排队情报",
    tabActive: "有效排队",
    tabAllBlocked: "含挂起/依赖",
    blockedBadge: "{n} 个依赖/挂起",
    colPartition: "分区",
    colWaiting: "有效排队",
    colOldest: "当前等待最久",
    colMedian90d: "90天 p50",
    colReason: "主要原因",
    noActiveQueue: "当前无有效资源排队",
  },
  atlas: {
    title: "集群占用图谱",
    subtitle: "按用户展示 GPU 与 CPU 池的实时占用分布",
    clickHint: "点击任意用户方块查看其全部作业",
    healthyBar: "全部 {n} 台计算节点运行正常",
    nodesCount: "{n} 节点",
  },
  inspector: {
    poolTitle: "资源池检查器",
    userTitle: "用户作业检查器",
    tabLive: "实时占用",
    tabBuilder: "命令生成器",
    allocationMap: "硬件占用分布",
    endingSoonest: "即将结束",
    pendingQueue: "等待队列",
    searchJobs: "按用户、作业 ID 或分区过滤…",
    noRunning: "该池当前无运行中作业",
    noPending: "该池当前无排队作业",
    runningJobs: "运行中作业",
    pendingJobs: "排队中作业",
    filterInExplorer: "在资源浏览中打开",
    partitionLabel: "分区",
    layoutLabel: "GPU 排布",
    nodesLabel: "节点数 (-N)",
    coresLabel: "CPU 核数",
    memLabel: "内存 (--mem)",
    timeLabel: "时长 (-t)",
    scriptLabel: "脚本名",
    licenseLabel: "许可证 (-L)",
    ptySwitch: "切换回填 PTY 命令",
    ptyRestore: "恢复普通 salloc",
    policyNotes: "分区策略与默认限制",
  },
  explorer: {
    tabJobs: "作业",
    tabNodes: "节点",
    tabPartitions: "分区与策略",
    searchPlaceholder: "按作业 ID、用户、节点、分区或原因过滤…",
    mineOnly: "只看我的",
    allPools: "全部池",
    allStates: "全部状态",
    runningOnly: "运行中",
    pendingOnly: "排队中",
    nodeMatrix: "节点状态矩阵",
    nodeTable: "节点详细遥测",
    msCollapsed: "Materials Studio 专用分区（{n} 个，需许可证）",
    jobDetails: "作业请求参数",
    expandMs: "展开 Materials Studio",
    hideMs: "收起 Materials Studio",
    licenses: "集群许可证余量",
  },
  trends: {
    title: "90 天历史趋势",
    subtitle: "集群长期利用率、真实排队分布与每日空闲窗口",
    dailyPattern: "24 小时空闲率规律",
    waitDist: "各分区排队时长分布",
    weeklyLoad: "每周利用率与活跃用户数",
    submitHeatmap: "提交热力图（星期 × 小时）",
    outcomes: "作业结果与用户集中度",
    weekday: "工作日",
    weekend: "周末",
    bestWindow: "最空闲 4 小时窗口",
    startWithin1h: "1 小时内启动率",
    backfilling: "后台正在回填历史数据…",
    unavailable: "历史统计暂不可用。",
  },
  login: {
    recommended: "负载更低 · 推荐登录",
    offline: "连接不可达",
    loadPerCore: "单核负载",
    cpuBusy: "CPU 占用",
    iowait: "I/O 等待",
    memory: "内存",
    swap: "Swap",
    disks: "磁盘分区",
    history24h: "24 小时负载走势",
    topProc: "高占用进程",
    topUsers: "活跃用户",
    notConfigured: "当前实例未配置登录节点监控。",
  },
  handbook: {
    tabSsh: "SSH 入门",
    tabSlurm: "Slurm 指南",
    tabContainers: "容器指南",
    tabAbout: "项目与策略源码",
    loadSources: "加载 Slurm 原始策略源码与校验报告",
    loadingSources: "正在加载策略源码…",
  },
  switcher: {
    byAgy: "by agy",
    classic: "返回经典版",
    classicTitle: "切换回经典版界面",
  },
  workbench: {
    title: "调度与申请工作台",
    subtitle: "全分区实时可执行光谱 · 双区可行性滑块与精调命令行",
    scopeGpu: "GPU 分区",
    scopeCpu: "CPU 与大内存",
    filterAll: "全部",
    filterMultiGpu: "支持多卡",
    filterHighMem: "超大内存 (1TB+)",
    partitionSpectrum: "分区可行性光谱",
    tunerTitle: "参数微调台",
    resetDefaults: "恢复默认",
    openLivePool: "实时占用",
    linkedDefault: "随核数联动",
    customMem: "手动 --mem",
    pinnedSalloc: "salloc 固定 {wall}",
    whereToRun: "在哪运行？",
    whereBody: "SSH 登录到计算集群登录节点后，在终端里直接执行：",
    openHandbook: "查看登录节点指南",
    strandedToggle: "展开未命中节点排查（{n} 台有卡暂不可用）",
    tuneAction: "微调申请",
    liveAction: "实时占用",
    msToggle: "Materials Studio 专用分区（{n}）",
    startsNowLegend: "可立即启动",
    queuesLegend: "上限范围内（排队）",
    defaultLegend: "无参数默认",
    noPartitions: "当前筛选条件下没有分区。",
  },
};

const JA: V2Copy = {
  brandTag: "テレメトリ・ワークベンチ",
  nav: {
    pulse: "パルス",
    explore: "エクスプローラー",
    trends: "トレンド",
    login: "ログインノード",
    handbook: "ハンドブック",
  },
  search: {
    trigger: "検索",
    placeholder: "ユーザー・ジョブID・ノード・パーティション・ページを検索…",
    empty: "一致する項目はありません。",
    users: "実行中のユーザー",
    pools: "計算プール",
    partitions: "パーティション",
    jobs: "ジョブ",
    nodes: "ノード",
    actions: "クイック操作",
    navigate: "ページ移動",
  },
  identity: {
    myId: "自分の ID",
    setTitle: "クラスタのユーザー名を設定（ブラウザのみ保存）",
    placeholder: "例: s2510xxx",
    hint: "全画面で自分のジョブと占有をハイライトします。外部送信されません。",
    clear: "クリア",
    save: "適用",
    setAsMe: "自分の ID に設定",
    isYou: "自分",
    myStrip: "自分のクラスタ状況",
    runningN: "実行中 {n}",
    pendingN: "待機中 {n}",
    nextEst: "開始予定 {t}",
    noneActive: "現在実行中・待機中のジョブはありません",
    viewMine: "自分のジョブを見る →",
  },
  advisor: {
    title: "今すぐ実行できる？",
    subtitle: "Slurm ポリシー・バックフィル空隙のリアルタイム判定",
    presets: {
      gpu1: "GPU 1枚",
      gpu2: "GPU 2枚",
      gpu4: "マルチGPU (4枚)",
      cpuQuick: "短時間 CPU",
      cpu32: "32コア CPU",
      highMem: "大容量メモリ (1TB+)",
    },
    modeInteractive: "対話 (salloc)",
    modeBatch: "バッチ (sbatch)",
    walltime: "制限時間",
    wallMax: "上限",
    fineTune: "詳細指定",
    coresOpt: "コア数 (-n/-c)",
    memOpt: "メモリ (--mem)",
    autoPinNote: "単一ノードのメモリ超過を防ぐため -n {n} を自動付与",
    pinnedInteractiveNote: "対話ジョブの上限時間はプラグインにより {wall} に固定",
    ptyTip: "バックフィル枠に入る PTY レシピ (-t {t}) へ切替",
    startsNow: "即起動可",
    backfillGap: "バックフィル可",
    memBypass: "--mem 調整で可",
    queues: "キュー待ち",
    maint: "メンテナンス",
    freeOf: "{free}/{total} 空き",
    nextIn: "最短 {t} 後空き",
    medianWait: "90日中央値 {t}",
    noMedian: "90日待機データなし",
    selected: "選択中",
    inspectPool: "プール詳細",
    allHealthy: "全ノード正常",
  },
  matrix: {
    gpuHeading: "GPU 計算プール",
    cpuHeading: "CPU・大容量メモリプール",
    statusReady: "利用可能",
    statusBusy: "フル稼働中",
    statusHeld: "制約・予約あり",
    statusMaint: "メンテナンス",
    inspect: "詳細",
    freesIn: "{t} 解放",
    gpuUsed: "{used}/{total} GPU 使用中",
    coresFree: "{free} コア空き",
    running: "実行中",
    queued: "待機中",
    outsideLabel: "Slurm 対象外",
  },
  activity: {
    releaseTitle: "解放レーダー",
    releaseHint: "まもなく終了するジョブ",
    tabGpu: "GPU",
    tabCpu: "CPU",
    tabAll: "すべて",
    batchCollapsed: "×{n}",
    noReleases: "終了予定の割り当てはありません",
    queueTitle: "キュー情報",
    tabActive: "実待機",
    tabAllBlocked: "保留/依存含む",
    blockedBadge: "保留/依存 {n}",
    colPartition: "パーティション",
    colWaiting: "待機",
    colOldest: "最長実待機",
    colMedian90d: "90日 p50",
    colReason: "主な理由",
    noActiveQueue: "資源待ちはありません",
  },
  atlas: {
    title: "占有アトラス",
    subtitle: "ユーザー別の GPU / CPU 占有分布",
    clickHint: "ユーザーのタイルをクリックするとジョブ一覧を表示",
    healthyBar: "計算ノード全 {n} 台が正常稼働中",
    nodesCount: "{n} ノード",
  },
  inspector: {
    poolTitle: "プール・インスペクタ",
    userTitle: "ユーザー・インスペクタ",
    tabLive: "ライブ占有",
    tabBuilder: "コマンド生成",
    allocationMap: "占有マップ",
    endingSoonest: "終了間近",
    pendingQueue: "待機中ジョブ",
    searchJobs: "ユーザー・ジョブID・パーティションで絞込…",
    noRunning: "実行中ジョブはありません",
    noPending: "待機中ジョブはありません",
    runningJobs: "実行中のジョブ",
    pendingJobs: "待機中のジョブ",
    filterInExplorer: "エクスプローラーで開く",
    partitionLabel: "パーティション",
    layoutLabel: "GPU 配置",
    nodesLabel: "ノード数 (-N)",
    coresLabel: "コア数",
    memLabel: "メモリ (--mem)",
    timeLabel: "時間 (-t)",
    scriptLabel: "スクリプト",
    licenseLabel: "ライセンス (-L)",
    ptySwitch: "バックフィル PTY 形式を使用",
    ptyRestore: "通常の salloc に戻す",
    policyNotes: "パーティション制限と既定値",
  },
  explorer: {
    tabJobs: "ジョブ",
    tabNodes: "ノード",
    tabPartitions: "パーティション・ポリシー",
    searchPlaceholder: "ID・ユーザー・ノード・パーティション・理由で絞込…",
    mineOnly: "自分のジョブのみ",
    allPools: "すべてのプール",
    allStates: "すべて",
    runningOnly: "実行中",
    pendingOnly: "待機中",
    nodeMatrix: "ノード・マトリクス",
    nodeTable: "ノード詳細テーブル",
    msCollapsed: "Materials Studio 専用パーティション（{n} 個 · ライセンス必要）",
    jobDetails: "ジョブ要求詳細",
    expandMs: "Materials Studio を表示",
    hideMs: "Materials Studio を隠す",
    licenses: "ライセンス残数",
  },
  trends: {
    title: "90日間トレンド",
    subtitle: "長期利用率・待機時間分布・時間帯別の空き傾向",
    dailyPattern: "24時間の空き傾向",
    waitDist: "パーティション別 待機時間分布",
    weeklyLoad: "週次利用率・アクティブユーザー数",
    submitHeatmap: "投入ヒートマップ（曜日 × 時間）",
    outcomes: "終了ステータスと占有集中度",
    weekday: "平日",
    weekend: "週末",
    bestWindow: "最も空いている 4 時間",
    startWithin1h: "1時間以内の開始率",
    backfilling: "履歴集計を作成中です…",
    unavailable: "集計データは現在利用できません。",
  },
  login: {
    recommended: "低負荷 · 推奨",
    offline: "応答なし",
    loadPerCore: "コアあたり負荷",
    cpuBusy: "CPU 使用率",
    iowait: "I/O 待機",
    memory: "メモリ",
    swap: "Swap",
    disks: "ディスク",
    history24h: "24時間負荷推移",
    topProc: "上位プロセス",
    topUsers: "上位ユーザー",
    notConfigured: "ログインノードの監視は設定されていません。",
  },
  handbook: {
    tabSsh: "SSH 入門",
    tabSlurm: "Slurm ガイド",
    tabContainers: "コンテナ",
    tabAbout: "監視について・ソース",
    loadSources: "Slurm ポリシー原文と検証レポートを読み込む",
    loadingSources: "読み込み中…",
  },
  switcher: {
    byAgy: "by agy",
    classic: "クラシック版へ",
    classicTitle: "クラシック版の UI に戻る",
  },
  workbench: {
    title: "リクエスト調整ワークベンチ",
    subtitle: "全パーティションの即時起動スペクトラム・スライダー精密調整",
    scopeGpu: "GPU パーティション",
    scopeCpu: "CPU・大容量メモリ",
    filterAll: "すべて",
    filterMultiGpu: "マルチGPU可",
    filterHighMem: "大容量メモリ (1TB+)",
    partitionSpectrum: "パーティション起動スペクトラム",
    tunerTitle: "パラメータ微調整",
    resetDefaults: "デフォルトに戻す",
    openLivePool: "リアルタイム占有",
    linkedDefault: "コア数連動",
    customMem: "個別 --mem",
    pinnedSalloc: "salloc 固定 {wall}",
    whereToRun: "どこで実行？",
    whereBody: "ログインノードへ SSH 接続した端末でそのまま実行してください。",
    openHandbook: "接続ガイドを見る",
    strandedToggle: "空き GPU が入らない理由（{n} ノード）",
    tuneAction: "調整・申請",
    liveAction: "リアルタイム占有",
    msToggle: "Materials Studio 専用（{n}）",
    startsNowLegend: "即起動可",
    queuesLegend: "上限内（待機）",
    defaultLegend: "既定値",
    noPartitions: "一致するパーティションはありません。",
  },
};

/** every language's copy, for the filler check in i18n/locales.test.ts */
export const V2_COPIES = { en: EN, zh: ZH, ja: JA };

export function useV2Copy(): V2Copy {
  const { lang } = useI18n();
  if (lang === "zh" || lang === "zh-Hant") return ZH;
  if (lang === "ja") return JA;
  return EN;
}

export function fmtV2(template: string, vars: Record<string, string | number>): string {
  let out = template;
  for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
  return out;
}
