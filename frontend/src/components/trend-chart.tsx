"use client";

import { useEffect, useRef } from "react";
import { init, use, type ECharts } from "echarts/core";
import { BarChart, LineChart } from "echarts/charts";
import {
  DataZoomComponent,
  GridComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { Filters } from "@/lib/model";
import {
  initialWindow,
  trendOption,
  type TrendPoints,
  type TrendWindow,
} from "@/lib/trend";

use([
  DataZoomComponent,
  GridComponent,
  TooltipComponent,
  BarChart,
  LineChart,
  CanvasRenderer,
]);

export function TrendChart({
  points,
  type,
  daily,
  disabled,
  onChoose,
  onZoom,
}: {
  points: TrendPoints;
  type: Filters["chart_type"];
  daily: boolean;
  disabled: boolean;
  onChoose: (time: string) => void;
  onZoom: (window: TrendWindow) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<ECharts | null>(null);
  const zoom = useRef<TrendWindow | null>(null);

  useEffect(() => {
    const node = container.current!;
    const instance = init(node, undefined, { renderer: "canvas" });
    chart.current = instance;
    instance.on("datazoom", () => {
      const [range] = instance.getOption().dataZoom as TrendWindow[];
      if (!range) return;
      zoom.current = { startValue: range.startValue, endValue: range.endValue };
      onZoom(zoom.current);
    });
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(node);
    return () => {
      observer.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, [onZoom]);

  useEffect(() => {
    zoom.current ??= initialWindow(points);
    chart.current!.setOption(trendOption(points, type, daily, zoom.current), {
      notMerge: true,
    });
  }, [points, type, daily, onZoom]);

  useEffect(() => {
    if (disabled) return;
    const instance = chart.current!;
    const renderer = instance.getZr();
    // Select the entire time bucket, including the space above short bars.
    function choose(event: { offsetX: number; offsetY: number }) {
      const pixel = [event.offsetX, event.offsetY];
      if (!instance.containPixel({ gridIndex: 0 }, pixel)) return;
      const index = instance.convertFromPixel({ xAxisIndex: 0 }, event.offsetX);
      if (typeof index === "number" && points[index])
        onChoose(points[index].time);
    }
    renderer.on("click", choose);
    return () => {
      renderer.off("click", choose);
    };
  }, [disabled, points, onChoose]);

  return (
    <div
      ref={container}
      className="traffic-chart"
      role="img"
      aria-label={
        "流量" +
        (type === "bar" ? "柱状图" : "折线图") +
        "，可通过下方时段选择器查看上传和下载量"
      }
    />
  );
}
