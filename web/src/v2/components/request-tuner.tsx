import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  ArrowUpRight,
  ChevronDown,
  CircleHelp,
  Clock,
  Cpu,
  Layers,
  Link2,
  Link2Off,
  RotateCcw,
  Terminal,
  Zap,
} from "lucide-react";
import { CopyButton } from "@/components/common/copy-button";
import {
  dayClockLabel,
  fmtMemRaw,
  gpuReasonText,
  jobSizeText,
  layoutPlacementLabel,
  missingText,
  nodeChoices,
  nodeFreeText,
  nodePinText,
  resourceParts,
  resourceText,
} from "@/components/common/verdict-text";
import { coresText, durText, poolTitle, useT, wallText, type TFn } from "@/i18n";
import { clusterClock } from "@/lib/cluster-time";
import { cpuPartitionStatus } from "@/lib/cpu-partition";
import {
  cpuDefaultSpreads,
  cpuPlacedNodes,
  cpuProbeRows,
  cpuStartLimits,
  cpuStartMemMb,
  liveCpuStart,
  type CpuProbeState,
} from "@/lib/cpu-probes";
import { singleNodeCoreFlag } from "@/lib/default-request";
import { coresPerNode, poolCapacity } from "@/lib/derive";
import { fmtDur } from "@/lib/format";
import { gpuFitSnapshot, slotContenders, type GpuBackfillTipData, type GpuFitInfo } from "@/lib/gpu-fit";
import { gpuLayouts, type GpuLayout, type GpuNodeShape } from "@/lib/gpu-layout";
import { gpuStartCount, gpuStatus, layoutFit } from "@/lib/gpu-partition";
import { licenseBusy, licensePlan } from "@/lib/licenses";
import { cpuProbeDetail, cpuProbeLabel, cpuProbeTone, fmtPolicyLimit, policyLimitRows } from "@/lib/policy-hints";
import { poolContenders, queueModel, type Waiter } from "@/lib/queue";
import { buildRequestCommand, carriesNodePin, shouldShowGapShell, spellsTasks } from "@/lib/request-command";
import {
  fmtGb,
  fmtGbNear,
  fmtSize,
  largestPassing,
  linearTicks,
  normalizeMem,
  numberOptions,
  parseHumanTime,
  parseMemoryInputMb,
  quantizeWalltime,
  walltimeTicks,
  withinCapInt,
} from "@/lib/request-input";
import { requestLimits, type PoolShape } from "@/lib/request-limits";
import {
  allowsMultiNode,
  defaultRequestSec,
  interactiveForcedLabel,
  interactiveForcedSec,
  minutesToSlurmTime,
  parseWalltimeSec,
  partitionCap,
  partitionDefaults,
  partitionDown,
  partitionPolicy,
  type Tone,
  wallLabelSec,
} from "@/lib/slurm";
import { cn } from "@/lib/utils";
import type { Partition, Pool, Snapshot } from "@/types/snapshot";
import { TelemetryTrack } from "@/v2/components/telemetry-track";
import { fmtV2, useV2Copy } from "@/v2/copy";

export interface RequestTunerProps {
  snap: Snapshot;
  pool: Pool;
  partition: string;
  nowMs: number;
  preferMultiGpu?: boolean;
  compact?: boolean;
  onInspectPool?: () => void;
}

export function RequestTuner({
  snap,
  pool,
  partition,
  nowMs,
  preferMultiGpu = false,
  compact = false,
  onInspectPool,
}: RequestTunerProps) {
  const t = useT();
  const v2 = useV2Copy();
  const isGpu = pool.kind === "gpu";
  const cap = partitionCap(partition, snap.policy);
  const perNodeCoreCount = coresPerNode(pool);
  const selectedPart = snap.partitions.find((p) => p.name === partition);
  const gpuShape: GpuNodeShape = {
    gpus: selectedPart?.spec.gpu_per_node ?? 0,
    cores: perNodeCoreCount,
    memMb: pool.mem_per_node,
    count: pool.nodes,
  };
  const layouts = isGpu
    ? gpuLayouts(cap, gpuShape, allowsMultiNode(cap, gpuShape.count)).layouts
    : [];
  const defaultGpuKey = preferMultiGpu
    ? (layouts.find((l) => l.gpus > 1)?.key ?? "1")
    : "1";

  const [mode, setMode] = useState<"interactive" | "script">("interactive");
  const [ptyOn, setPtyOn] = useState(false);
  const [scriptFile, setScriptFile] = useState("job.sh");
  const [nodes, setNodes] = useState("");
  const [cores, setCores] = useState("");
  const [mem, setMem] = useState("");
  const [time, setTime] = useState("");
  const [timeText, setTimeText] = useState("");
  const [gpuKey, setGpuKey] = useState(defaultGpuKey);
  const [license, setLicense] = useState("");
  const [whereOpen, setWhereOpen] = useState(false);
  const [strandedOpen, setStrandedOpen] = useState(false);

  const resetAll = () => {
    setMode("interactive");
    setPtyOn(false);
    setNodes("");
    setCores("");
    setMem("");
    setTime("");
    setTimeText("");
    setGpuKey("1");
    setLicense("");
  };

  const hasOverrides = Boolean(
    nodes || cores || mem || time || timeText || gpuKey !== "1" || ptyOn || license || mode !== "interactive",
  );

  const policy = partitionPolicy(partition, snap.policy);
  const q = queueModel(snap);
  const groupRunning = q.running(partition);
  const groupLimitReached = q.groupFull(partition);

  const limitShape: PoolShape = {
    nodes: selectedPart?.nodes ?? pool.nodes,
    coresPerNode: perNodeCoreCount,
    memPerNodeMb: pool.mem_per_node,
    gpusPerNode: selectedPart?.spec.gpu_per_node ?? 0,
  };
  const baseLimits = requestLimits(partition, snap.policy, limitShape, isGpu);
  const coreCountRaw = withinCapInt(cores, cap.maxCores, cap.minCores);
  const nodeLimit = requestLimits(partition, snap.policy, limitShape, isGpu, coreCountRaw).maxNodes;
  const nodeCount = nodeLimit > 0 ? withinCapInt(nodes, nodeLimit) : 0;
  const coreCount = nodeCount && coreCountRaw && coreCountRaw < nodeCount ? 0 : coreCountRaw;
  // -n N (tasks, which may spread) or -n 1 -c N (one node)
  const asTasks = spellsTasks(baseLimits.coresAsTasks, nodeCount);

  const layout = layouts.length > 1 ? layouts.find((l) => l.key === gpuKey) ?? null : null;
  const multiGpu = !!layout && layout.gpus > 1;

  const gpuFit = isGpu ? gpuFitSnapshot(snap, pool, cap, partition) : null;

  const memRaw = mem.trim();
  const normalizedMem = normalizeMem(memRaw);
  const parsedMemMb = normalizedMem ? parseMemoryInputMb(normalizedMem) : 0;
  const defaultFit = baseLimits.defaultFit;
  const overflowExtraGpus = isGpu && defaultFit
    ? (partitionDefaults(partition, snap.policy).gpus_per_node ?? 0) * Math.max(0, defaultFit.nodesNeeded - 1)
    : 0;
  const singleNodeFlag = singleNodeCoreFlag(defaultFit);

  const effMemGb = requestLimits(partition, snap.policy, limitShape, isGpu, coreCount, nodeCount).maxMemGb;
  const maxMemMb = effMemGb ? effMemGb * 1024 : 0;
  const memTooHigh = parsedMemMb > 0 && maxMemMb > 0 && parsedMemMb > maxMemMb;
  const memValue = normalizedMem && !memTooHigh ? normalizedMem : "";
  const memError = memRaw && !normalizedMem
    ? t("pool.memInvalid")
    : memTooHigh
      ? t("pool.memTooHigh", { max: `${effMemGb}G` })
      : null;
  const memOverrideMb = memValue ? parsedMemMb : 0;

  const contenders = isGpu ? poolContenders(snap, pool.id) : [];
  const limitRows = policyLimitRows(policy, groupRunning, t);

  const wallSec = wallLabelSec(cap.wall);
  const timeSel = time.trim() && (!wallSec || parseWalltimeSec(time) <= wallSec) ? time : "";
  const cpuRows = !isGpu ? cpuProbeRows(pool, snap) : [];
  const partDefaults = partitionDefaults(partition, snap.policy);
  const memPerCore = partDefaults.def_mem_per_cpu_mb ?? 0;

  const overflowPinned = Boolean(defaultFit && !defaultFit.fitsOneNode);
  const defCores = overflowPinned && defaultFit ? defaultFit.maxCoresOnOneNode : (partDefaults.cores ?? 0);
  const hasAdvancedOverrides = Boolean(nodeCount || coreCount || memValue || timeSel);
  const selectedCpuRow = !hasAdvancedOverrides && !overflowPinned
    ? cpuRows.find((row) => row.partition === partition) ?? null
    : null;

  const ptyActive = mode === "interactive" && isGpu && ptyOn;
  const pinnedSec = interactiveForcedSec(partition, snap.policy);
  const pinnedLabel = interactiveForcedLabel(partition, snap.policy) ?? "";
  const forcedSec = mode === "interactive" && !ptyActive ? pinnedSec : null;
  const ptyTime = timeSel || (pinnedSec ? minutesToSlurmTime(pinnedSec / 60) : "");

  const verdictSec = (mode === "interactive" && !ptyActive ? pinnedSec : null)
    ?? (parseWalltimeSec(ptyActive ? ptyTime : timeSel) || wallSec);

  const gpu = isGpu ? gpuStatus(snap, pool, partition, { memMb: memOverrideMb, timeSec: verdictSec }, nowMs) : null;
  const gpuTip = gpu?.memTip ?? null;
  const bfTip = gpu?.gapTip ?? null;
  const bfWindowSec = bfTip ? parseWalltimeSec(bfTip.t) : 0;
  const bfVariant: "script" | "switch" | "fits" | null = !bfTip
    ? null
    : forcedSec === null
      ? "script"
      : bfWindowSec >= forcedSec
        ? (bfTip.mem ? "fits" : null)
        : "switch";

  const defaultGpuBlocked = Boolean(isGpu && gpuFit && gpuFit.rawFree > 0 && gpuFit.schedulable <= 0);
  const showGpuFitDetails = Boolean(defaultGpuBlocked && !memValue);

  // the -N the command carries: the one chosen, or the pin nobody chose
  const nodePinned = !multiGpu && carriesNodePin({ pinOneNode: baseLimits.pinOneNode, nodeCount, coreCount });
  const askedNodes = nodeCount || (nodePinned ? 1 : 0);
  const cpuLive = (sec: number | undefined) => liveCpuStart(snap, partition, {
    cores: coreCount || (overflowPinned ? defCores : 0),
    nodes: askedNodes,
    memMb: memOverrideMb,
    timeSec: sec,
  });

  const cpuState: CpuProbeState | null = !isGpu
    ? hasAdvancedOverrides || overflowPinned || (verdictSec || Infinity) !== defaultRequestSec(partition, snap.policy)
      ? cpuLive(verdictSec)
      : cpuPartitionStatus(snap, partition).state
    : null;

  const layoutCheck = multiGpu && layout && !groupLimitReached
    ? layoutFit(snap, partition, layout, verdictSec, nowMs)
    : null;

  const startsLabel = (starts: boolean) => t(starts ? "verdict.now" : "verdict.queue");
  const shown: { tone: Tone; label: string; detail: string } | null = layoutCheck && layout
    ? {
        tone: layoutCheck.starts ? "ok" : "warn",
        label: startsLabel(layoutCheck.starts),
        detail: t(
          layout.packed
            ? (layoutCheck.starts ? "pool.gpuLayoutIdleOk" : "pool.gpuLayoutIdleShort")
            : (layoutCheck.starts ? "pool.gpuLayoutSpreadOk" : "pool.gpuLayoutSpreadShort"),
          { n: layout.nodes, m: layoutCheck.fits },
        ),
      }
    : gpu
      ? { tone: gpu.now ? "ok" : "warn", label: startsLabel(Boolean(gpu.now)), detail: gpuReasonText(gpu, t) }
      : cpuState === "now" || cpuState === "queued"
        ? {
            tone: cpuState === "now" ? "ok" : "warn",
            label: startsLabel(cpuState === "now"),
            detail: cpuState === "queued"
              ? cpuQueueDetail(snap, pool, selectedPart, { nodeCount, coreCount, spread: asTasks && askedNodes !== 1 }, t)
              : "",
          }
        : null;

  const script = scriptFile.trim() || "job.sh";
  const clusterLicenses = snap.licenses ?? [];
  const licPlan = licensePlan(partDefaults, clusterLicenses, license, t("pool.licensePlaceholder"));
  const licFlag = licPlan.flag ? [licPlan.flag] : [];
  const gpuType = isGpu && !partDefaults.gpus_per_node ? pool.gpu?.type : undefined;
  const withGpuType = (flags: string[]) => !gpuType
    ? flags
    : flags.some((f) => f.startsWith("--gres=gpu:"))
      ? flags.map((f) => f.replace(/^--gres=gpu:(\d+)$/, `--gres=gpu:${gpuType}:$1`))
      : [...flags, `--gres=gpu:${gpuType}:1`];

  const cmd = buildRequestCommand({
    partition,
    requiredFlags: withGpuType(
      multiGpu && layout
        ? [...licFlag, ...layout.flags]
        : [...licFlag, ...(singleNodeFlag ? [singleNodeFlag] : [])],
    ),
    nodeCount: multiGpu ? undefined : nodeCount,
    coreCount: multiGpu ? undefined : coreCount,
    coresAsTasks: baseLimits.coresAsTasks,
    pinOneNode: baseLimits.pinOneNode,
    memValue: multiGpu ? undefined : memValue,
    timeValue: timeSel,
    forcedInteractiveSeconds: forcedSec,
    mode,
    pty: ptyActive,
    ptyTime,
    scriptFile: script,
  });

  // a request without -N may land on several nodes: how many now
  const placedNodes = !isGpu && baseLimits.multiNode && !askedNodes
    ? cpuPlacedNodes(snap, partition, {
        cores: coreCount || (overflowPinned ? defCores : 0),
        memMb: memOverrideMb,
        timeSec: verdictSec,
      })
    : 0;
  const nodeOptions = nodeLimit > 0 ? numberOptions(nodeLimit, [1, 2, 3, 4, 8, 16, 32, ...(nodeCount ? [nodeCount] : [])]) : [];
  // where the default is one node, "1" is that default: there is no "auto"
  const nodeChoice = nodeCount ? String(nodeCount) : baseLimits.pinOneNode ? "1" : "";
  const chooseNodes = (v: string) => setNodes(baseLimits.pinOneNode && v === "1" ? "" : v);

  const coresNow = coreCount || defCores;
  const coresPerRequestedNode = Math.max(1, Math.ceil(coresNow / (nodeCount || 1)));
  const defMemMb = coresPerRequestedNode * memPerCore;
  const memShownMb = memValue ? parsedMemMb : defMemMb;
  const coreMin = cap.minCores ?? 1;
  const coreMax = Math.max(coreMin, cap.maxCores ?? perNodeCoreCount);
  const setCoreCount = (v: number) => setCores(v === defCores && !nodeCount ? "" : String(v));

  const licenseRejected = (licPlan.kind === "required" && !license) || licPlan.kind === "missing";
  const licenseQueued = licenseBusy(licPlan);
  const probeRejected = Boolean(selectedCpuRow && !licPlan.flag && selectedCpuRow.state === "failed");
  const judged = !licenseRejected && !probeRejected;
  const blockedAll = groupLimitReached || licenseQueued;

  const gpuStartsAt = (memMb: number, timeSec: number) =>
    gpuStatus(snap, pool, partition, { memMb, timeSec }, nowMs).now !== null;

  const cpuLimits = judged && !isGpu
    ? cpuStartLimits(snap, partition, { nodes: nodeCount, memMb: memOverrideMb, timeSec: verdictSec })
    : null;
  const coreGreen = !cpuLimits ? undefined : blockedAll ? 0 : cpuLimits.maxCores;
  const coreHintText = coreGreen !== undefined && coreGreen >= coreMin && coresNow > coreGreen
    ? t(cpuLimits?.spread ? "pool.hintCoresOverMulti" : "pool.hintCoresOverSingle", { n: coreGreen })
    : null;
  const coreFix = coreHintText && coreGreen !== undefined
    ? { label: t("pool.useCores", { n: coreGreen }), onClick: () => setCoreCount(coreGreen) }
    : null;
  const coreNoneReason = coreGreen === 0 && !blockedAll
    ? nodeCount ? t("pool.hintNodesNone", { n: nodeCount }) : t("pool.hintCoresNone", { n: coreMin })
    : null;

  const gpuCounts = [...new Set(layouts.map((l) => l.gpus))].sort((a, b) => a - b);
  const gpuCount = layout?.gpus ?? 1;
  const showGpuControls = isGpu && gpuCounts.length > 1;
  const gpuGreen = isGpu && judged
    ? blockedAll ? 0 : gpuStartCount(snap, pool, partition, { memMb: memOverrideMb, timeSec: verdictSec }, nowMs)
    : undefined;
  const layoutStarts = (l: GpuLayout) => layoutFit(snap, partition, l, verdictSec, nowMs).starts;
  const setGpuCount = (n: number) => {
    const target = gpuCounts.reduce((best, c) => (Math.abs(c - n) < Math.abs(best - n) ? c : best), gpuCounts[0] ?? 1);
    if (target <= 1) {
      setGpuKey("1");
      return;
    }
    const opts = layouts.filter((x) => x.gpus === target);
    const l = opts.find(layoutStarts) ?? opts[0];
    if (l) setGpuKey(l.key);
  };
  const countLayouts = layouts.filter((l) => l.gpus === gpuCount && l.gpus > 1);
  const linkNote = multiGpu && layout && gpuShape.gpus > 1
    ? layout.nodes === 1
      ? t("pool.gpuLinkNode", { n: layout.gpusPerNode })
      : layout.gpusPerNode > 1
        ? t("pool.gpuLinkPacked", { n: layout.gpusPerNode })
        : t("pool.gpuLinkSpread")
    : "";
  const startingAlt = multiGpu && layout && judged && !blockedAll && !layoutStarts(layout)
    ? countLayouts.find((l) => l.key !== layout.key && layoutStarts(l)) ?? null
    : null;
  const gpuNoneReason = gpuGreen === 0 && !blockedAll
    ? pool.gpu?.next_free
      ? t("pool.hintGpuNoneNext", {
          gpu: pool.gpu.label,
          when: dayClockLabel(pool.gpu.next_free.at, t),
          n: Math.max(1, pool.gpu.next_free.gpus ?? 1),
        })
      : t("pool.hintGpuNone", { gpu: pool.gpu?.label ?? "GPU" })
    : null;

  const layoutMemMb = multiGpu && layout ? layout.coresPerGpu * layout.gpusPerNode * memPerCore : 0;
  const coresSpread = Boolean(judged && !isGpu && cpuDefaultSpreads(snap, partition, coresNow, verdictSec, nodeCount));
  const memSpreadLinked = coresSpread && !memValue;
  const memSearchMb = !judged || layoutMemMb > 0 || !effMemGb
    ? undefined
    : blockedAll
      ? 0
      : isGpu
        ? largestPassing(1, effMemGb, (gb) => gpuStartsAt(gb * 1024, verdictSec)) * 1024
        : cpuStartMemMb(snap, partition, coresNow, nodeCount, verdictSec);
  const memGreenMb = isGpu && memSearchMb !== undefined && !blockedAll && !memValue
    ? gpu?.now ? Math.max(memSearchMb, defMemMb) : Math.min(memSearchMb, Math.max(0, defMemMb - 1))
    : memSearchMb;
  const memNode = gpuTip && memGreenMb !== undefined
    && gpuFit?.stranded.some((r) => r.node.name === gpuTip.node && Math.floor(r.freeMemMb / 1024) === Math.floor(memGreenMb / 1024))
    ? gpuTip.node
    : "";
  const memSpreads = !isGpu && judged && !nodeCount && memGreenMb !== undefined
    && memGreenMb > cpuStartMemMb(snap, partition, coresNow, 1, verdictSec);
  const memFix = memGreenMb !== undefined && memGreenMb >= 1024 ? fmtGb(memGreenMb) : "";
  const memHintText = memFix && !memSpreadLinked && memShownMb > memGreenMb!
    ? isGpu
      ? memNode
        ? t("pool.hintMemOverGpuNode", { mem: memFix, node: memNode })
        : t("pool.hintMemOverGpu", { mem: memFix })
      : memSpreads
        ? t("pool.hintMemOverSpread", { mem: memFix, cores: coresNow })
        : t("pool.hintMemOverCpu", { mem: memFix, cores: coresPerRequestedNode })
    : null;
  const memFixAction = memHintText ? { label: t("pool.useMem", { mem: memFix }), onClick: () => setMem(memFix) } : null;

  const defMemLabel = fmtGbNear(effMemGb ? Math.min(defMemMb, effMemGb * 1024) : defMemMb);
  const defMemGb = effMemGb ? Math.min(effMemGb, defMemMb / 1024) : defMemMb / 1024;
  const setMemGb = (gb: number) => setMem(Math.abs(gb - defMemGb) < 1 / 1024 ? "" : `${Math.round(gb)}G`);

  const timeLocked = forcedSec !== null;
  const showTimeSlider = wallSec > 0 || timeLocked;
  const timeMax = Math.max(wallSec, pinnedSec ?? 0);
  const timeMin = Math.min(600, timeMax);
  const timeDefaultSec = timeLocked ? (forcedSec ?? timeMax) : ptyActive && pinnedSec ? pinnedSec : wallSec;
  const timeShownSec = timeLocked ? timeDefaultSec : timeSel ? parseWalltimeSec(timeSel) : timeDefaultSec;
  const startsWithin = (sec: number) => isGpu
    ? multiGpu ? Boolean(layout && layoutFit(snap, partition, layout, sec, nowMs).starts) : gpuStartsAt(memOverrideMb, sec)
    : cpuLive(sec) === "now";
  const timeGreenSec = !judged || !showTimeSlider
    ? undefined
    : blockedAll
      ? 0
      : largestPassing(Math.ceil(timeMin / 60), Math.floor(timeMax / 60), (m) => startsWithin(m * 60)) * 60;
  const setTimeSec = (sec: number) => {
    setTimeText("");
    setTime(Math.abs(sec - timeDefaultSec) < 1 ? "" : minutesToSlurmTime(Math.max(1, Math.round(sec / 60))));
  };
  const switchToScriptTime = (sec: number) => {
    if (timeLocked && Math.abs(sec - timeShownSec) < 1) return;
    setMode("script");
    setTimeText("");
    setTime(wallSec && Math.abs(sec - wallSec) < 1 ? "" : minutesToSlurmTime(Math.max(1, Math.round(sec / 60))));
  };
  const timeHintText = (!timeLocked || !bfTip) && timeGreenSec !== undefined && timeGreenSec >= timeMin && timeShownSec > timeGreenSec
    ? bfTip
      ? t("pool.hintTimeOver", { t: durText(t, timeGreenSec), node: bfTip.node, until: clusterClock(bfTip.untilMs) })
      : t("pool.hintTimeOverPlain", { t: durText(t, timeGreenSec) })
    : null;
  const timeFixAction = timeHintText && timeGreenSec !== undefined
    ? {
        label: t(timeLocked ? "pool.useTimeScript" : "pool.useTime", { t: durText(t, timeGreenSec) }),
        onClick: () => (timeLocked ? switchToScriptTime(timeGreenSec) : setTimeSec(timeGreenSec)),
      }
    : null;

  const typedSec = parseHumanTime(timeText);
  const timeError = timeText.trim()
    ? !typedSec
      ? t("pool.timeInvalid")
      : wallSec && typedSec > wallSec
        ? t("pool.timeTooHigh", { max: wallText(t, cap.wall) })
        : null
    : null;

  const baseVerdict = probeRejected
    ? { tone: cpuProbeTone("failed"), label: cpuProbeLabel("failed", t) }
    : shown
      ? { tone: shown.tone, label: shown.label }
      : null;
  const verdict = licenseRejected
    ? { tone: "bad" as const, label: t("verdict.rejected") }
    : licenseQueued && baseVerdict?.tone === "ok"
      ? { tone: "warn" as const, label: t("verdict.queue") }
      : baseVerdict;

  const sliderHintShown = Boolean(coreHintText || memHintText || timeHintText || startingAlt || (gpuGreen !== undefined && gpuGreen >= 1 && gpuCount > gpuGreen));
  const bfTipShown = Boolean(bfTip && bfVariant && (bfVariant !== "script" || bfTip.mem));
  const commandReason = licPlan.kind === "required" && !license
    ? t("pool.licenseRequired", { p: partition })
    : licPlan.kind === "missing"
      ? t("pool.licenseMissing", { bad: licPlan.pluginDefault ?? "" })
      : licenseQueued && licPlan.license
        ? t("pool.licenseBusy", { name: licPlan.license.name, used: licPlan.license.used, total: licPlan.license.total })
        : groupLimitReached && policy.grpJobs
          ? groupRunning >= policy.grpJobs
            ? t("pool.groupFullReason", { p: partition, n: groupRunning, max: policy.grpJobs })
            : t("pool.groupTakenReason", { p: partition, n: groupRunning, max: policy.grpJobs, k: policy.grpJobs - groupRunning })
          : verdict?.tone !== "warn" || sliderHintShown || bfTipShown
            ? null
            : gpuNoneReason ?? coreNoneReason ?? (shown?.detail && !showGpuFitDetails ? shown.detail : null);

  const probeFailed = probeRejected && selectedCpuRow ? cpuProbeDetail(selectedCpuRow, "failed", t) : "";
  const policyText = fmtPolicyLimit(cap, isGpu, t, partition, pool.mem_per_node, snap.policy, gpuShape, perNodeCoreCount);
  const perGpuCores = layout?.coresPerGpu || Math.max(1, Math.floor(gpuShape.cores / Math.max(1, gpuShape.gpus)));

  return (
    <div className="flex flex-col gap-3.5">
      {/* Header strip: identity + mode switch + actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border/80 pb-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-foreground">
            <Cpu className="h-4 w-4 text-primary" />
            {partition}
          </span>
          <span className="text-xs text-muted-foreground">· {poolTitle(t, pool)}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5">
            {(["interactive", "script"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  if (m === "script") setPtyOn(false);
                }}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  mode === m ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {m === "interactive" ? v2.advisor.modeInteractive : v2.advisor.modeBatch}
              </button>
            ))}
          </div>

          {hasOverrides && (
            <button
              type="button"
              onClick={resetAll}
              title={v2.workbench.resetDefaults}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden sm:inline">{v2.workbench.resetDefaults}</span>
            </button>
          )}

          {onInspectPool && (
            <button
              type="button"
              onClick={onInspectPool}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:border-primary/40"
            >
              <span>{v2.workbench.openLivePool}</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Script filename input in batch mode */}
      {mode === "script" && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">{v2.inspector.scriptLabel}</span>
          <input
            value={scriptFile}
            onChange={(e) => setScriptFile(e.target.value)}
            aria-label={v2.inspector.scriptLabel}
            className="h-7 w-36 rounded-lg border border-border bg-[var(--v2-surface-subtle)] px-2.5 font-mono text-xs text-foreground outline-none focus:border-primary"
          />
        </div>
      )}

      {/* GPU count + topology pills */}
      {showGpuControls && (
        <div className="space-y-2 rounded-xl border border-border/80 bg-[var(--v2-surface-subtle)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="font-semibold text-foreground">{t("pool.gpuSlider")}</span>
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">--gres</code>
            </div>
            <span className="text-xs text-muted-foreground">
              {t("pool.perGpuShare", { cores: perGpuCores, mem: fmtGbNear(perGpuCores * memPerCore) })}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {gpuCounts.map((c) => {
              const active = gpuCount === c;
              const ok = gpuGreen !== undefined && c <= gpuGreen;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setGpuCount(c)}
                  className={cn(
                    "tnum inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-medium transition-colors",
                    active
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {gpuGreen !== undefined && (
                    <span className={cn("h-1.5 w-1.5 rounded-full", ok ? "bg-[var(--v2-ready-fill)]" : "bg-[var(--v2-amber-fill)]")} />
                  )}
                  {c} GPU
                </button>
              );
            })}
          </div>

          {countLayouts.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-xs text-muted-foreground">{v2.inspector.layoutLabel}:</span>
              {countLayouts.map((l) => (
                <button
                  key={l.key}
                  type="button"
                  onClick={() => setGpuKey(l.key)}
                  className={cn(
                    "rounded-md border px-2 py-0.5 text-xs transition-colors",
                    l.key === layout?.key
                      ? "border-primary bg-primary/10 font-medium text-primary"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {layoutPlacementLabel(l, t)}
                </button>
              ))}
            </div>
          )}

          {linkNote && <p className="text-xs text-muted-foreground">{linkNote}</p>}

          {gpuGreen !== undefined && gpuGreen >= 1 && gpuCount > gpuGreen && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-warn-fg">
              <span>{t("pool.hintGpuOver", { n: gpuGreen })}</span>
              <button
                type="button"
                onClick={() => setGpuCount(gpuGreen)}
                className="rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 font-medium text-primary hover:bg-primary/15"
              >
                {t("pool.useGpus", { n: gpuGreen })}
              </button>
            </div>
          )}

          {startingAlt && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-warn-fg">
              <span>{t("pool.layoutAltStarts", { layout: layoutPlacementLabel(startingAlt, t) })}</span>
              <button
                type="button"
                onClick={() => setGpuKey(startingAlt.key)}
                className="rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 font-medium text-primary hover:bg-primary/15"
              >
                {t("pool.useLayout")}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Dual-zone slider tracks */}
      <div className={cn("grid gap-3", !compact && "md:grid-cols-2")}>
        {!isGpu && (
          <TelemetryTrack
            label={t("pool.cores")}
            flag={asTasks ? "-n" : "-c"}
            ariaLabel={t("pool.cores")}
            min={coreMin}
            origin={0}
            max={coreMax}
            value={Math.min(coreMax, Math.max(coreMin, coresNow))}
            onChange={setCoreCount}
            snaps={[defCores, ...(coreGreen !== undefined ? [coreGreen] : []), ...linearTicks(coreMin, coreMax).map((tk) => tk.value)]}
            green={coreGreen}
            greenLabel={coreGreen !== undefined && coreGreen >= coreMin && coreGreen < coreMax ? String(coreGreen) : undefined}
            ticks={linearTicks(coreMin, coreMax)}
            inputValue={cores}
            inputPlaceholder={String(defCores)}
            onInputChange={setCores}
            hint={coreHintText}
            fixAction={coreFix}
          />
        )}

        <div className={cn("min-w-0", !compact && isGpu && "md:col-span-2")}>
          {layoutMemMb > 0 && effMemGb ? (
            <TelemetryTrack
              label={t("kpi.memory")}
              flag="--mem"
              qualifier={t("pool.perNode")}
              ariaLabel={t("kpi.memory")}
              min={1}
              max={effMemGb}
              value={Math.min(effMemGb, layoutMemMb / 1024)}
              ticks={[{ value: 1, label: "1G" }, { value: effMemGb, label: `${effMemGb}G` }]}
              inputValue={`${Math.min(Math.round(layoutMemMb / 1024), effMemGb)}G`}
              inputPlaceholder={`${Math.min(Math.round(layoutMemMb / 1024), effMemGb)}G`}
              readOnly
              lockedNote={t("pool.memLockedTip", {
                cores: layout!.coresPerGpu * layout!.gpusPerNode,
                per: fmtMemRaw(memPerCore),
                mem: `${Math.min(Math.round(layoutMemMb / 1024), effMemGb)}G`,
              })}
            />
          ) : memSpreadLinked ? (
            <div className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-border/80 bg-[var(--v2-surface-subtle)] p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-foreground">{t("kpi.memory")}</span>
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">--mem</code>
                </div>
                <button
                  type="button"
                  onClick={() => setMem(memGreenMb !== undefined && memGreenMb >= 1024 ? fmtGb(Math.min(memGreenMb, maxMemMb || Infinity)) : defMemLabel)}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-xs font-medium text-primary hover:border-primary/40"
                >
                  <Link2 className="h-3 w-3" />
                  {v2.workbench.customMem}
                </button>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t("pool.memPerCoreTotal", { per: fmtMemRaw(memPerCore), total: fmtSize(coresNow * memPerCore) })}
              </p>
            </div>
          ) : effMemGb ? (
            <TelemetryTrack
              label={t("kpi.memory")}
              flag="--mem"
              qualifier={t("pool.perNode")}
              ariaLabel={t("kpi.memory")}
              badge={
                memPerCore > 0 ? (
                  <button
                    type="button"
                    onClick={() => setMem(memValue ? "" : defMemLabel)}
                    title={
                      isGpu
                        ? t(!memValue ? "pool.memLinkedTipGpu" : "pool.memUnlinkedTipGpu", { n: coresNow, per: fmtMemRaw(memPerCore) })
                        : t(!memValue ? "pool.memLinkedTip" : "pool.memUnlinkedTip", { per: fmtMemRaw(memPerCore) })
                    }
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs transition-colors",
                      !memValue
                        ? "border-primary/30 bg-primary/10 text-primary"
                        : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {!memValue ? <Link2 className="h-3 w-3" /> : <Link2Off className="h-3 w-3" />}
                    <span>{!memValue ? v2.workbench.linkedDefault : v2.workbench.customMem}</span>
                  </button>
                ) : undefined
              }
              min={1}
              origin={0}
              max={effMemGb}
              value={Math.min(effMemGb, Math.max(1, memShownMb / 1024))}
              onChange={setMemGb}
              snaps={[defMemGb, ...(memGreenMb && memGreenMb >= 1024 ? [Math.floor(memGreenMb / 1024)] : [])]}
              green={memGreenMb !== undefined ? memGreenMb / 1024 : undefined}
              greenLabel={memGreenMb !== undefined && memGreenMb >= 1024 && memGreenMb / 1024 < effMemGb ? fmtGb(memGreenMb) : undefined}
              ticks={[{ value: 1, label: "1G" }, { value: effMemGb, label: fmtSize(effMemGb * 1024) }]}
              inputValue={mem}
              inputPlaceholder={defMemLabel || t("pool.default")}
              inputInvalid={Boolean(memError)}
              onInputChange={setMem}
              hint={memHintText}
              fixAction={memFixAction}
              error={memError}
              tip={coresSpread ? t("pool.memPerNodeTip") : undefined}
            />
          ) : (
            <div className="flex flex-col justify-between gap-2 rounded-xl border border-border/80 bg-[var(--v2-surface-subtle)] p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-foreground">{t("kpi.memory")}</span>
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">--mem</code>
                </div>
                <input
                  value={mem}
                  placeholder={defMemLabel || t("pool.default")}
                  onChange={(e) => setMem(e.target.value)}
                  aria-label={t("kpi.memory")}
                  className={cn(
                    "h-7 w-[4.75rem] rounded-lg border bg-card px-2 text-end font-mono text-xs font-semibold outline-none focus:border-primary",
                    memError ? "border-bad text-bad-fg" : "border-border",
                  )}
                />
              </div>
              {memError && <p className="text-xs text-bad-fg">{memError}</p>}
            </div>
          )}
        </div>

        {showTimeSlider && (
          <div className={cn("min-w-0", !compact && "md:col-span-2")}>
            {timeLocked ? (
              <TelemetryTrack
                label={t("pool.walltime")}
                flag="-t"
                ariaLabel={t("pool.walltime")}
                badge={
                  <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                    {fmtV2(v2.workbench.pinnedSalloc, { wall: wallText(t, pinnedLabel) })}
                  </span>
                }
                scale="log"
                min={timeMin}
                max={timeMax}
                value={timeShownSec}
                onChange={switchToScriptTime}
                quantize={quantizeWalltime}
                snaps={[
                  timeShownSec,
                  ...(timeGreenSec && timeGreenSec >= timeMin ? [timeGreenSec] : []),
                  ...walltimeTicks(timeMin, timeMax).map((tk) => tk.value),
                ]}
                green={timeGreenSec}
                greenLabel={timeGreenSec !== undefined && timeGreenSec >= timeMin ? fmtDur(timeGreenSec) : undefined}
                ticks={walltimeTicks(timeMin, timeMax)}
                inputValue=""
                inputPlaceholder={pinnedLabel || fmtDur(timeShownSec)}
                onInputChange={(text) => {
                  const sec = parseHumanTime(text);
                  setMode("script");
                  setTimeText(text);
                  if (sec > 0 && (!wallSec || sec <= wallSec)) {
                    setTime(minutesToSlurmTime(Math.max(1, Math.round(sec / 60))));
                  }
                }}
                tip={t("pool.timeSwitchTip", { t: durText(t, timeShownSec) })}
                hint={timeHintText}
                fixAction={timeFixAction}
              />
            ) : (
              <TelemetryTrack
                label={t("pool.walltime")}
                flag="-t"
                ariaLabel={t("pool.walltime")}
                scale="log"
                min={timeMin}
                max={timeMax}
                value={Math.min(timeMax, Math.max(timeMin, timeShownSec))}
                onChange={setTimeSec}
                quantize={quantizeWalltime}
                snaps={[
                  timeDefaultSec,
                  ...(timeGreenSec && timeGreenSec >= timeMin ? [timeGreenSec] : []),
                  ...walltimeTicks(timeMin, timeMax).map((tk) => tk.value),
                ]}
                green={timeGreenSec}
                greenLabel={timeGreenSec !== undefined && timeGreenSec >= timeMin ? fmtDur(timeGreenSec) : undefined}
                ticks={walltimeTicks(timeMin, timeMax)}
                inputValue={timeText || (timeSel ? fmtDur(parseWalltimeSec(timeSel)) : "")}
                inputPlaceholder={fmtDur(timeDefaultSec)}
                inputInvalid={Boolean(timeError)}
                onInputChange={(text) => {
                  setTimeText(text);
                  const sec = parseHumanTime(text);
                  if (!text.trim()) setTime("");
                  else if (sec > 0 && (!wallSec || sec <= wallSec)) {
                    setTime(minutesToSlurmTime(Math.max(1, Math.round(sec / 60))));
                  }
                }}
                hint={timeHintText}
                fixAction={timeFixAction}
                error={timeError}
              />
            )}
          </div>
        )}
      </div>

      {/* Multi-node selector (-N) */}
      {!multiGpu && nodeOptions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/80 bg-[var(--v2-surface-subtle)] px-3 py-2 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-foreground">{t("pool.nodesLabel")}</span>
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">-N</code>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {nodeChoices(nodeOptions, baseLimits.pinOneNode, t).map((opt) => (
              <button
                key={opt.value || "auto"}
                type="button"
                onClick={() => chooseNodes(opt.value)}
                className={cn(
                  "rounded-md border px-2 py-0.5 font-mono text-xs transition-colors",
                  nodeChoice === opt.value
                    ? "border-primary bg-primary/10 font-semibold text-primary"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {(nodeCount > 0 || placedNodes > 1) && (
            <span className="text-muted-foreground">
              · {nodeCount ? t("pool.nodeRequestHint") : t("pool.multiNodePlaced", { n: placedNodes })}
            </span>
          )}
        </div>
      )}

      {/* License selector (-L) */}
      {licPlan.kind === "required" && clusterLicenses.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/80 bg-[var(--v2-surface-subtle)] px-3 py-2 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-foreground">{t("pool.licenseLabel")}</span>
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">-L</code>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {clusterLicenses.map((l) => (
              <button
                key={l.name}
                type="button"
                onClick={() => setLicense(l.name)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-xs transition-colors",
                  license === l.name
                    ? "border-primary bg-primary/10 font-semibold text-primary"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{l.name.split("@")[0]}</span>
                <span className={l.free > 0 ? "text-ok-fg" : "text-warn-fg"}>
                  {l.free}/{l.total}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Terminal command console */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-[var(--v2-terminal-bg)] text-slate-100 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 px-3.5 py-2 text-xs">
          <div className="flex items-center gap-2">
            <Terminal className="h-3.5 w-3.5 text-emerald-400" />
            {verdict && <VerdictPill tone={verdict.tone} label={verdict.label} />}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setWhereOpen((prev) => !prev)}
              aria-expanded={whereOpen}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs transition-colors hover:bg-white/10 hover:text-white",
                whereOpen ? "bg-white/10 text-white" : "text-slate-400",
              )}
            >
              <CircleHelp className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{v2.workbench.whereToRun}</span>
            </button>
            <CopyButton
              text={cmd}
              label
              className="rounded-md bg-slate-800/90 px-2.5 py-1 text-slate-100 hover:bg-slate-700 hover:text-white"
            />
          </div>
        </div>

        <div className="px-3.5 py-3">
          {ptyActive ? (
            <pre className="subtle-scroll overflow-x-auto font-mono text-xs leading-relaxed text-slate-100">
              <code>{cmd}</code>
            </pre>
          ) : (
            <div className="subtle-scroll flex items-center gap-2 overflow-x-auto font-mono text-xs leading-relaxed">
              <span aria-hidden className="select-none text-slate-500">
                $
              </span>
              <code className="whitespace-nowrap">{renderHighlightedCommand(cmd)}</code>
            </div>
          )}
        </div>
      </div>

      {/* Where to run toggle note */}
      {whereOpen && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-[var(--v2-surface-subtle)] px-3 py-2 text-xs text-muted-foreground">
          <span>{v2.workbench.whereBody}</span>
          <Link to="/login" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            {v2.workbench.openHandbook}
            <ArrowUpRight className="h-3 w-3" />
          </Link>
        </div>
      )}

      {/* Command-level blocking reason or failed probe */}
      {commandReason && <p className="text-xs leading-relaxed text-warn-fg">{commandReason}</p>}
      {probeFailed && <p className="text-xs leading-relaxed text-bad-fg">{probeFailed}</p>}

      {/* Backfill gap quick-apply card */}
      {bfTip && bfVariant && (bfVariant !== "script" || bfTip.mem) && (
        <BackfillBanner
          tip={bfTip}
          variant={bfVariant}
          forced={wallText(t, pinnedLabel)}
          applied={
            bfVariant === "fits"
              ? memValue === bfTip.mem
              : bfVariant === "switch"
                ? false
                : timeSel === bfTip.t && (!bfTip.mem || memValue === bfTip.mem)
          }
          onApply={() => {
            const applied = bfVariant === "fits"
              ? memValue === bfTip.mem
              : bfVariant !== "switch" && timeSel === bfTip.t && (!bfTip.mem || memValue === bfTip.mem);
            if (applied) {
              if (bfTip.mem) setMem("");
              if (bfVariant !== "fits") setTime("");
              setPtyOn(false);
              return;
            }
            if (bfTip.mem) setMem(bfTip.mem);
            if (bfVariant !== "fits") {
              setTime(bfTip.t);
              setTimeText("");
              if (bfVariant === "switch") setPtyOn(true);
            }
          }}
          t={t}
        />
      )}

      {/* Active PTY backfill shell note */}
      {shouldShowGapShell({ isGpu, mode, ptyActive }) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/[0.06] px-3 py-2 text-xs leading-relaxed">
          <span className="text-foreground">
            {t("pool.ptyNote")}
            {!timeSel && (
              <>
                {" "}
                {pinnedLabel ? t("pool.ptyNoteDefaultTime", { t: wallText(t, pinnedLabel) }) : t("pool.ptyNoteNoTime")}
              </>
            )}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPtyOn(false);
                setTime("");
                setTimeText("");
                if (memValue && (memValue === bfTip?.mem || memValue === gpuTip?.mem)) setMem("");
              }}
              className="rounded-md border border-primary/40 bg-card px-2 py-0.5 font-medium text-primary hover:bg-primary/10"
            >
              {t("pool.ptyBack")}
            </button>
            <Link to="/handbook?tab=slurm" className="text-primary hover:underline">
              {t("pool.scriptPtyMore")}
            </Link>
          </div>
        </div>
      )}

      {/* Policy notes + auto-pin explanation */}
      <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
        {!multiGpu && coreCount > 0 && (
          <p>{asTasks ? t("pool.taskFlagMany") : t("pool.taskFlagOne", { tasks: partDefaults.tasks ?? defCores })}</p>
        )}
        {defaultFit && !defaultFit.fitsOneNode && !coreCount && (
          <p>
            {t("pool.defaultOverflow", {
              partition,
              n: defaultFit.maxCoresOnOneNode,
              cores: defaultFit.cores,
              per: fmtMemRaw(defaultFit.memPerCoreMb),
              need: fmtMemRaw(defaultFit.memMb),
              node: fmtMemRaw(defaultFit.node.memMb),
            })}{" "}
            {pool.nodes < defaultFit.nodesNeeded
              ? t("pool.defaultOverflowRefused", { n: defaultFit.maxCoresOnOneNode })
              : overflowExtraGpus > 0
                ? t("pool.defaultOverflowSplitGpu", { n: defaultFit.maxCoresOnOneNode, nodes: defaultFit.nodesNeeded, gpus: overflowExtraGpus })
                : t("pool.defaultOverflowSplit", { n: defaultFit.maxCoresOnOneNode, nodes: defaultFit.nodesNeeded })}
          </p>
        )}
        {nodePinned && (
          <p>{nodePinText(overflowPinned ? defCores : partDefaults.tasks ?? defCores, isGpu ? partDefaults.gpus_per_node ?? 0 : 0, t)}</p>
        )}
        {licPlan.kind === "default" && licPlan.license && (
          <p>{t("pool.licenseAuto", { name: licPlan.license.name, free: licPlan.license.free, total: licPlan.license.total })}</p>
        )}
        {licPlan.kind === "fixed" && licPlan.license && (
          <p className="text-warn-fg">
            {t("pool.licenseFixed", { bad: licPlan.pluginDefault ?? "", good: licPlan.license.name })}
          </p>
        )}
        {isGpu && mode === "script" && (
          <p className="inline-flex flex-wrap items-center gap-1">
            <Clock className="h-3 w-3 shrink-0" />
            <span>{t("pool.scriptPtyHint")}</span>
            <Link to="/handbook?tab=slurm" className="text-primary hover:underline">
              {t("pool.scriptPtyMore")}
            </Link>
          </p>
        )}
        {(policyText || limitRows.length > 0) && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5">
            <Layers className="h-3 w-3 shrink-0" />
            {policyText && <span className="font-mono">{policyText}</span>}
            {limitRows.map((row) => (
              <span key={row.key}>· {row.label}</span>
            ))}
          </div>
        )}
      </div>

      {/* Collapsible stranded GPU nodes breakdown */}
      {showGpuFitDetails && gpuFit && gpuFit.stranded.length > 0 && (
        <StrandedBreakdown
          fit={gpuFit}
          contenders={contenders}
          open={strandedOpen}
          onToggle={() => setStrandedOpen((prev) => !prev)}
          toggleLabel={fmtV2(v2.workbench.strandedToggle, { n: gpuFit.stranded.length })}
          t={t}
        />
      )}
    </div>
  );
}

function renderHighlightedCommand(cmd: string): ReactNode {
  const parts = cmd.split(/(\s+)/);
  return parts.map((tok, i) => {
    if (!tok || /^\s+$/.test(tok)) return tok;
    if (i === 0 && (tok === "salloc" || tok === "sbatch")) {
      return (
        <span key={i} className="font-semibold text-emerald-300">
          {tok}
        </span>
      );
    }
    if (i > 0 && parts[i - 2] === "-p") {
      return (
        <span key={i} className="font-semibold text-sky-300">
          {tok}
        </span>
      );
    }
    if (tok.startsWith("-")) {
      return (
        <span key={i} className="text-amber-200">
          {tok}
        </span>
      );
    }
    return (
      <span key={i} className="text-slate-100">
        {tok}
      </span>
    );
  });
}

function VerdictPill({ tone, label }: { tone: Tone; label: string }) {
  const cls: Record<Tone, string> = {
    ok: "bg-emerald-500/15 text-emerald-300",
    warn: "bg-amber-500/15 text-amber-300",
    bad: "bg-red-500/15 text-red-300",
    info: "bg-sky-500/15 text-sky-300",
    neutral: "bg-slate-600/30 text-slate-300",
  };
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold", cls[tone])}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

function BackfillBanner({
  tip,
  variant,
  forced,
  applied,
  onApply,
  t,
}: {
  tip: GpuBackfillTipData;
  variant: "script" | "switch" | "fits";
  forced: string;
  applied: boolean;
  onApply: () => void;
  t: TFn;
}) {
  const until = clusterClock(tip.untilMs);
  const text = variant === "switch"
    ? tip.mem
      ? t("pool.bfTipSalloc", { node: tip.node, until, mem: tip.mem, t: tip.t, forced })
      : t("pool.bfTipSallocTime", { node: tip.node, until, t: tip.t, forced })
    : variant === "fits"
      ? t("pool.bfTipFits", { node: tip.node, until, mem: tip.mem, forced })
      : tip.mem
        ? t("pool.bfTipText", { node: tip.node, until, mem: tip.mem, t: tip.t })
        : t("pool.bfTipTextTime", { node: tip.node, until, t: tip.t });

  const applyLabel = variant === "switch"
    ? t("pool.bfTipSallocApply")
    : variant === "fits"
      ? t("pool.fitTipApply", { mem: tip.mem })
      : tip.mem
        ? t("pool.bfTipApply", { mem: tip.mem, t: tip.t })
        : t("pool.bfTipApplyTime", { t: tip.t });

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn/35 bg-warn-soft px-3 py-2 text-xs leading-relaxed">
      <div className="flex min-w-0 items-start gap-2 text-foreground">
        <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn-fg" />
        <span>{text}</span>
      </div>
      <button
        type="button"
        onClick={onApply}
        className={cn(
          "shrink-0 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors",
          applied
            ? "border-ok/40 bg-ok-soft text-ok-fg"
            : "border-warn/50 bg-card text-warn-fg hover:bg-warn/10",
        )}
      >
        {applied ? t("pool.fitTipApplied") : applyLabel}
      </button>
    </div>
  );
}

function StrandedBreakdown({
  fit,
  contenders,
  open,
  onToggle,
  toggleLabel,
  t,
}: {
  fit: GpuFitInfo;
  contenders: Waiter[];
  open: boolean;
  onToggle: () => void;
  toggleLabel: string;
  t: TFn;
}) {
  const rows = fit.stranded.slice(0, 4);
  const more = Math.max(0, fit.stranded.length - rows.length);
  const best = fit.stranded.find((r) => r.freeGpu >= 1 && r.freeCores >= fit.need.cores && r.freeMemMb > 1024) ?? fit.stranded[0];
  const contested = best ? slotContenders(best, contenders) : 0;

  return (
    <div className="rounded-xl border border-warn/30 bg-warn-soft/50 text-xs">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start font-medium text-warn-fg"
      >
        <span>{toggleLabel}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="space-y-2 border-t border-warn/20 px-3 py-2.5 leading-relaxed">
          <div className="text-foreground">
            {t("pool.fitNeed", { partition: fit.need.partition, need: resourceText(fit.need, t) })}
          </div>
          {contested > 0 && <div className="font-medium text-warn-fg">{t("pool.fitContestedNote", { n: contested })}</div>}
          <div className="text-muted-foreground">
            {t("pool.fitRawFree", { gpu: fit.rawFree, nodes: fit.stranded.length, sched: fit.schedulable })}
          </div>
          <div className="space-y-1.5">
            {rows.map((row) => {
              const allocated =
                row.usedGpu > 0 || row.node.alloc_cpus > 0 || row.node.alloc_memory > 0
                  ? resourceParts(row.usedGpu, row.node.alloc_cpus, row.node.alloc_memory, t)
                  : "";
              return (
                <div key={row.node.name} className="rounded-lg border border-border/70 bg-card/80 px-2.5 py-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono">
                    <span className="font-semibold text-primary">{row.node.name}</span>
                    <span className="text-muted-foreground">{t("pool.fitNodeLeft", { free: nodeFreeText(row, t) })}</span>
                    <span className="text-bad-fg">{t("pool.fitNodeMissing", { missing: missingText(row, t) })}</span>
                  </div>
                  {allocated && (
                    <div className="mt-0.5 font-mono text-muted-foreground">{t("pool.fitNodeAllocated", { used: allocated })}</div>
                  )}
                  {row.occupants.length > 0 && (
                    <div className="mt-0.5 truncate font-mono text-muted-foreground">
                      {t("pool.fitOccupants")}:{" "}
                      {row.occupants
                        .slice(0, 3)
                        .map((j) => `${j.user_name} #${j.job_id} (${jobSizeText(j, t)})`)
                        .join(" · ")}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {more > 0 && <div className="text-muted-foreground">{t("pool.fitMoreNodes", { n: more })}</div>}
        </div>
      )}
    </div>
  );
}

function cpuQueueDetail(
  snap: Snapshot,
  pool: Pool,
  part: Partition | undefined,
  req: { nodeCount: number; coreCount: number; spread: boolean },
  t: TFn,
): string {
  if (!part) return "";
  if (partitionDown(part)) return t("pool.queueReasonMaint");
  if ((part.available_nodes ?? 0) <= 0) return t("pool.queueReasonNoNode");
  if (req.nodeCount > (part.available_nodes ?? 0)) return t("pool.queueReasonNodes");
  const cap = poolCapacity(snap, pool.id);
  if (req.coreCount > 0 && req.coreCount > (req.spread ? cap.freeCores : cap.emptiestNodeFree)) {
    return t("pool.queueReasonCores");
  }
  const ahead = poolContenders(snap, pool.id).length;
  if (ahead <= 0) return "";
  const freeText = pool.cores.free > 0 ? coresText(t, pool.cores.free) : null;
  return freeText ? t("pool.queueFactAhead", { free: freeText, n: ahead }) : t("pool.queueFactBusy");
}
