import { test } from "node:test";
import assert from "node:assert/strict";
import { stamp, type Summary } from "../src/lib/model";
import { initialWindow, trendOption, trendPoints } from "../src/lib/trend";

const data: Summary = {
  from: "2026-12-15T00:00",
  to: "2026-12-15T05:00",
  timezone: "Asia/Shanghai",
  granularity: "hour",
  series_page: 0,
  series_pages: 1,
  total: { upload: 50, download: 150, apps: 1, nodes: 1, unknown: 0 },
  daily: [],
  ranking: [],
  events: [],
  series: [3600, 0, 3600, 450, 0].map((coverage, i) => ({
    time: `2026-12-15T0${i}:00:00+08:00`,
    duration: 3600,
    coverage,
    upload: i === 0 ? 50 : 0,
    download: i === 0 ? 150 : 0,
  })),
};
const points = trendPoints(data, stamp("2026-12-15T03:30"));

test("ECharts stacks traffic in bars but keeps upload and download lines separate", () => {
  for (const type of ["bar", "line"] as const) {
    const { series, yAxis } = trendOption(points, type, false);
    assert.ok(Array.isArray(series));
    assert.equal(series.length, 2);
    assert.deepEqual(
      series.map((s) => s.name),
      ["下载", "上传"],
    );
    assert.deepEqual(
      series.map((s) => s.data),
      [
        [150, "-", 0, 0, "-"],
        [50, "-", 0, 0, "-"],
      ],
    );
    for (const s of series) {
      assert.equal(s.type, type);
      if (s.type === "bar") assert.equal(s.stack, "traffic");
      if (s.type === "line") {
        assert.equal(s.connectNulls, false);
        assert.equal(s.stack, undefined);
      }
    }
    assert.ok(yAxis && !Array.isArray(yAxis) && Number(yAxis.max) >= 200);
  }
});

test("trend distinguishes observed zero from missing, partial and future buckets", () => {
  assert.deepEqual(
    points.map((p) => p.coverageLabel),
    ["有采集记录", "无采集记录", "有采集记录", "部分记录", "未到达"],
  );
  const [slice] = trendPoints({
    ...data,
    from: "2026-12-15T00:15",
    to: "2026-12-15T00:45",
    series: data.series.slice(0, 1),
  });
  assert.equal(slice.start, stamp("2026-12-15T00:15"));
  assert.equal(slice.end, stamp("2026-12-15T00:45"));
});

test("a full minute day keeps all points but only opens 120 around the peak", () => {
  const day = Array.from({ length: 1440 }, (_, i) => ({
    ...points[2],
    time: `2026-12-15T${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}:00+08:00`,
  }));
  for (const [index, start] of [
    [0, 0],
    [700, 640],
    [1439, 1320],
  ]) {
    day[index].sum = day[index].download = 100;
    assert.deepEqual(initialWindow(day), {
      startValue: start,
      endValue: start + 119,
    });
    day[index].sum = day[index].download = 0;
  }
  const range = { startValue: 300, endValue: 380 };
  const { dataZoom, series } = trendOption(day, "bar", false, range);
  assert.ok(Array.isArray(dataZoom) && dataZoom.length === 2);
  for (const zoom of dataZoom) {
    assert.equal(zoom.startValue, 300);
    assert.equal(zoom.endValue, 380);
    assert.equal(zoom.maxValueSpan, 359);
  }
  assert.ok(Array.isArray(series) && Array.isArray(series[0].data));
  assert.equal(series[0].data.length, 1440);
  assert.deepEqual(trendOption(day.slice(0, 120), "line", false).dataZoom, []);
});
