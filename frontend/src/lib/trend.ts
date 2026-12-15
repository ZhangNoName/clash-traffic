import type { BarSeriesOption, LineSeriesOption, EChartsOption } from "echarts";
import {
  bytes,
  chartCeiling,
  grains,
  pointInfo,
  type Filters,
  type Summary,
} from "./model";

export function trendPoints(data: Summary, now = Date.now()) {
  return data.series.map((p) => {
    const info = pointInfo(
      p,
      data.from,
      data.to,
      now,
      grains[data.granularity],
    );
    return {
      ...p,
      ...info,
      coverageLabel: info.future
        ? "未到达"
        : info.missing
          ? "无采集记录"
          : info.partial
            ? "部分记录"
            : "有采集记录",
    };
  });
}

export type TrendPoints = ReturnType<typeof trendPoints>;

export type TrendWindow = { startValue: number; endValue: number };

export function peakIndex(points: TrendPoints) {
  return points.reduce(
    (best, p, i) => (!p.future && p.sum >= points[best].sum ? i : best),
    0,
  );
}

export function initialWindow(points: TrendPoints): TrendWindow {
  const size = Math.min(points.length, 120);
  const startValue = Math.max(
    0,
    Math.min(points.length - size, peakIndex(points) - Math.floor(size / 2)),
  );
  return { startValue, endValue: Math.max(0, startValue + size - 1) };
}

export function trendOption(
  points: TrendPoints,
  type: Filters["chart_type"],
  daily: boolean,
  window = initialWindow(points),
): EChartsOption {
  const zoomable = points.length > 120;
  const multiDay =
    points[0]?.time.slice(0, 10) !== points.at(-1)?.time.slice(0, 10);
  const formatTime = (time: string) => {
    const date = time.slice(5, 10).replace("-", "/");
    const clock = time.slice(11, 16);
    if (daily) return date;
    return multiDay ? date + " " + clock : clock;
  };
  const max = chartCeiling(Math.max(4, ...points.map((p) => p.sum)));
  const axisLabel = { color: "#758278", fontSize: 13 };
  function series(
    key: "download" | "upload",
    name: string,
    color: string,
  ): BarSeriesOption | LineSeriesOption {
    // ECharts uses "-" for gaps. A recorded zero must stay on the baseline.
    const data = points.map((p) => (p.future || p.missing ? "-" : p[key]));
    if (type === "bar") {
      return {
        name,
        data,
        type,
        stack: "traffic",
        barMaxWidth: 32,
        itemStyle: { color, borderRadius: key === "upload" ? [3, 3, 0, 0] : 0 },
      };
    }
    return {
      name,
      data,
      type,
      color,
      connectNulls: false,
      symbol: "circle",
      symbolSize: 6,
      showSymbol: !zoomable,
      lineStyle: { width: 2.5 },
    };
  }
  return {
    animation: false,
    textStyle: { fontFamily: "system-ui, sans-serif" },
    grid: { top: 16, bottom: zoomable ? 83 : 40, left: 78, right: 16 },
    dataZoom: zoomable
      ? [
          {
            ...window,
            type: "slider",
            xAxisIndex: 0,
            height: 26,
            bottom: 14,
            minValueSpan: 4,
            maxValueSpan: 359,
            showDataShadow: true,
            realtime: false,
            brushSelect: false,
            borderColor: "#d7e5dd",
            fillerColor: "rgba(56,131,106,0.18)",
            handleStyle: { borderColor: "#38836a" },
            labelFormatter: (index: number) =>
              points[index]?.time.slice(5, 16).replace("T", " ") ?? "",
          },
          {
            ...window,
            type: "inside",
            xAxisIndex: 0,
            minValueSpan: 4,
            maxValueSpan: 359,
            zoomOnMouseWheel: "ctrl",
            moveOnMouseMove: true,
            preventDefaultMouseMove: false,
            throttle: 60,
          },
        ]
      : [],
    xAxis: {
      type: "category",
      data: points.map((p) => p.time),
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: {
        ...axisLabel,
        margin: 12,
        hideOverlap: true,
        formatter: formatTime,
      },
    },
    yAxis: {
      type: "value",
      min: 0,
      max,
      interval: max / 4,
      axisLabel: { ...axisLabel, formatter: bytes },
      splitLine: { lineStyle: { color: "#e8eee9" } },
    },
    tooltip: {
      trigger: "axis",
      confine: true,
      renderMode: "richText",
      borderWidth: 1,
      borderColor: "#dde8df",
      borderRadius: 12,
      backgroundColor: "rgba(255,255,255,0.97)",
      padding: 14,
      textStyle: { color: "#355e46", fontSize: 14, lineHeight: 24 },
      axisPointer:
        type === "bar"
          ? { type: "shadow", shadowStyle: { color: "rgba(23,118,95,0.05)" } }
          : { type: "line", lineStyle: { color: "#99b7aa" } },
      formatter(params) {
        const item = Array.isArray(params) ? params[0] : params;
        const p = item && points[item.dataIndex];
        if (!p) return "";
        const time = p.time.slice(0, 16).replace("T", " ");
        if (p.future || p.missing) return time + "\n" + p.coverageLabel;
        return [
          time,
          "下载 " + bytes(p.download),
          "上传 " + bytes(p.upload),
          p.coverageLabel,
        ].join("\n");
      },
    },
    series: [
      series("download", "下载", "#38836a"),
      series("upload", "上传", "#a797cd"),
    ],
  };
}
