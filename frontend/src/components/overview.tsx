"use client";
import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { TrendChart } from "./trend-chart";
import { initialWindow, peakIndex, trendPoints } from "@/lib/trend";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Choice, FiltersBar, QueryNotice } from "./controls";
import { useSummary, useTraffic } from "./store";
import {
  bytes,
  period,
  pointInfo,
  stamp,
  iso,
  grainNames,
  disambiguate,
  type Summary,
  type Point,
  type Filters,
} from "@/lib/model";

function Metrics({ data }: { data?: Summary }) {
  return (
    <section className="metrics-grid" aria-label="流量摘要">
      {[
        {
          label: "代理总流量",
          value: data ? data.total.upload + data.total.download : 0,
          icon: null,
        },
        { label: "下载", value: data?.total.download || 0, icon: ArrowDown },
        { label: "上传", value: data?.total.upload || 0, icon: ArrowUp },
      ].map(({ label, value, icon: Icon }, i) => (
        <Card
          key={label}
          className={i === 0 ? "metric-card primary-metric" : "metric-card"}
        >
          <CardContent>
            <div className="metric-label">
              {Icon && (
                <Icon
                  className={
                    "size-5 " + (i === 1 ? "text-primary" : "text-violet-500")
                  }
                />
              )}{" "}
              {label}
            </div>
            {data ? (
              <div className="metric-value">
                {bytes(value).split(" ")[0]}
                <span>{bytes(value).split(" ")[1]}</span>
              </div>
            ) : (
              <Skeleton className="mt-5 h-12 w-36" />
            )}
          </CardContent>
        </Card>
      ))}
    </section>
  );
}
export function TrafficCalendar({
  data,
  disabled = false,
}: {
  data: Summary;
  disabled?: boolean;
}) {
  const { setFilters } = useTraffic(),
    [hover, setHover] = useState("");
  if (data.daily.length < 28) return null;
  const months = new Map<string, Point[]>();
  for (const p of data.daily) {
    const m = p.time.slice(0, 7);
    months.set(m, [...(months.get(m) || []), p]);
  }
  const year = months.size > 1,
    last = data.daily.at(-1)!.time.slice(0, 4),
    first = data.daily[0].time.slice(0, 4),
    title = year
      ? `${first === last ? first : first + "–" + last} · 每日流量`
      : `${first} 年 ${Number(data.daily[0].time.slice(5, 7))} 月`;
  return (
    <Card className="calendar-card">
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>{title}</CardTitle>
        <span className="text-sm text-muted-foreground">点击日期查看当天</span>
      </CardHeader>
      <CardContent>
        <div className={year ? "year-grid" : "month-grid"}>
          {Array.from(months, ([month, points]) => (
            <section className="heat-month" key={month}>
              {year && <h3>{Number(month.slice(5))} 月</h3>}
              <div className="heat-grid">
                {["一", "二", "三", "四", "五", "六", "日"].map((d) => (
                  <span className="weekday" key={d}>
                    {d}
                  </span>
                ))}
                {Array.from(
                  {
                    length:
                      (new Date(
                        points[0].time.slice(0, 10) + "T12:00:00Z",
                      ).getUTCDay() +
                        6) %
                      7,
                  },
                  (_, i) => (
                    <span key={"blank" + i} />
                  ),
                )}
                {points.map((p) => {
                  const x = pointInfo(p, data.from, data.to),
                    description = `${p.time.slice(0, 10)} · ${x.future ? "未到达" : x.missing ? "无采集记录" : bytes(x.sum) + (x.partial ? " · 部分记录" : "")} · 下载 ${bytes(p.download)} / 上传 ${bytes(p.upload)}`;
                  return (
                    <button
                      type="button"
                      className={
                        "heat-day " +
                        (x.future
                          ? "future"
                          : x.missing
                            ? "unrecorded"
                            : "heat-" + x.level)
                      }
                      key={p.time}
                      title={description}
                      aria-label={description}
                      disabled={x.future || disabled}
                      onMouseEnter={() => setHover(description)}
                      onFocus={() => setHover(description)}
                      onClick={() =>
                        setFilters({
                          from: p.time.slice(0, 10) + "T00:00",
                          to: iso(stamp(p.time) + 86400000),
                          granularity: "hour",
                        })
                      }
                    >
                      <span>
                        {Number(p.time.slice(8, 10))}
                        {x.partial ? " ◦" : ""}
                      </span>
                      {!year && (
                        <strong>
                          {x.future ? "—" : x.missing ? "无记录" : bytes(x.sum)}
                        </strong>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
        <div className="heat-legend">
          {["0", "< 10 MB", "10–100 MB", "100 MB–1 GB", "≥ 1 GB"].map(
            (label, i) => (
              <span key={label}>
                <i className={"heat-" + i} />
                {label}
              </span>
            ),
          )}
          <span>
            <i className="unrecorded" />
            无记录
          </span>
          <span>◦ 部分记录</span>
        </div>
        <p className="heat-caption" aria-live="polite">
          {hover || "颜色表示已记录的上传与下载总量。"}
        </p>
      </CardContent>
    </Card>
  );
}
function Trend({
  data,
  disabled,
  onPage,
}: {
  data: Summary;
  disabled: boolean;
  onPage: (page: number) => void;
}) {
  const { filters: f, setFilters, preference, csrf, notify } = useTraffic(),
    [chosen, setChosen] = useState<string | null>(null);
  const plots = useMemo(() => trendPoints(data), [data]);
  const [window, setWindow] = useState(() => initialWindow(plots));
  const visible = plots.slice(window.startValue, window.endValue + 1);
  const current =
    visible.find((p) => p.time === chosen) ?? visible[peakIndex(visible)];
  const page = data.series_page;
  return (
    <Card className="trend-card">
      <CardHeader className="panel-heading">
        <CardTitle>流量趋势</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <div className="chart-legend">
            <span>
              <i />
              下载
            </span>
            <span>
              <i />
              上传
            </span>
          </div>
          <Choice
            label="图表类型"
            value={f.chart_type}
            disabled={!csrf}
            onChange={(v) =>
              void preference({ chart_type: v as Filters["chart_type"] }).catch(
                (e) => notify(e.message),
              )
            }
            items={[
              { value: "bar", label: "柱状图" },
              { value: "line", label: "折线图" },
            ]}
          />
          <Choice
            label="趋势粒度"
            value={f.granularity}
            onChange={(v) =>
              setFilters({ granularity: v as Filters["granularity"] })
            }
            items={[
              { value: "auto", label: "自动粒度" },
              ...Object.entries(grainNames).map(([value, label]) => ({
                value,
                label: "按" + label,
              })),
            ]}
          />
        </div>
      </CardHeader>
      <CardContent>
        {data.series_pages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 text-sm text-muted-foreground">
            <span>
              {iso(plots[0].start).replace("T", " ")} 至{" "}
              {iso(plots[plots.length - 1].end).replace("T", " ")}
            </span>
            <div className="flex items-center gap-1">
              <Button
                aria-label="上一段趋势"
                size="icon-sm"
                variant="ghost"
                disabled={disabled || page === 0}
                onClick={() => onPage(page - 1)}
              >
                <ChevronLeft />
              </Button>
              <select
                aria-label="趋势页码"
                disabled={disabled}
                value={page}
                onChange={(e) => onPage(Number(e.target.value))}
              >
                {Array.from({ length: data.series_pages }, (_, i) => (
                  <option key={i} value={i}>
                    {i + 1} / {data.series_pages}
                  </option>
                ))}
              </select>
              <Button
                aria-label="下一段趋势"
                size="icon-sm"
                variant="ghost"
                disabled={disabled || page + 1 === data.series_pages}
                onClick={() => onPage(page + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        )}
        <TrendChart
          points={plots}
          type={f.chart_type}
          daily={data.granularity === "day"}
          disabled={disabled}
          onChoose={setChosen}
          onZoom={setWindow}
        />
        <div className="chart-detail">
          {current && (
            <>
              <select
                aria-label="查看时段"
                className="period-select"
                value={current.time}
                disabled={disabled}
                onChange={(e) => setChosen(e.target.value)}
              >
                {visible.map((p) => (
                  <option key={p.time} value={p.time}>
                    {p.time.slice(5, 16).replace("T", " ")}
                  </option>
                ))}
              </select>
              <span>↓ {bytes(current.download)}</span>
              <span>↑ {bytes(current.upload)}</span>
              <span className="text-muted-foreground">
                {current.coverageLabel}
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled || current.future}
                onClick={() => {
                  setFilters({
                    from: iso(current.start),
                    to: iso(current.end),
                    granularity:
                      data.granularity === "day"
                        ? "hour"
                        : data.granularity === "hour"
                          ? "minute"
                          : data.granularity,
                  });
                }}
              >
                查看时段
                <ArrowUpRight className="size-4" />
              </Button>
            </>
          )}
        </div>
        {!data.total.upload && !data.total.download && (
          <p className="mt-3 text-center text-muted-foreground">
            当前范围暂无流量记录
          </p>
        )}
      </CardContent>
    </Card>
  );
}
function Ranking({ data, disabled }: { data: Summary; disabled: boolean }) {
  const { filters, setFilters } = useTraffic();
  const max = Math.max(1, ...data.ranking.map((r) => r.upload + r.download)),
    names = disambiguate(data.ranking);
  return (
    <Card className="ranking-card">
      <CardHeader>
        <CardTitle>流量排行</CardTitle>
      </CardHeader>
      <CardContent>
        <Tabs
          value={filters.group}
          onValueChange={(v) => setFilters({ group: v as Filters["group"] })}
        >
          <TabsList className="w-full mb-5">
            <TabsTrigger value="app">应用</TabsTrigger>
            <TabsTrigger value="subscription">订阅</TabsTrigger>
            <TabsTrigger value="node">节点</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="rank-list">
          {data.ranking.length ? (
            data.ranking.map((r, i) => (
              <button
                key={r.id}
                className="rank-row"
                disabled={disabled}
                onClick={() => setFilters({ [filters.group]: r.id })}
              >
                <span className="app-avatar">
                  {r.name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2)}
                </span>
                <span className="rank-body">
                  <span className="rank-title">
                    <span>{names[i].label}</span>
                    <strong>{bytes(r.upload + r.download)}</strong>
                  </span>
                  <span className="rank-track">
                    <i style={{ width: (r.download / max) * 100 + "%" }} />
                    <i style={{ width: (r.upload / max) * 100 + "%" }} />
                  </span>
                </span>
              </button>
            ))
          ) : (
            <p className="empty-state">暂无排行</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
export function Overview() {
  const { filters } = useTraffic();
  const scope = [filters.from, filters.to, filters.granularity].join("/");
  const [page, setPage] = useState<{ scope: string; index: number }>();
  const q = useSummary(page?.scope === scope ? page.index : undefined);
  return (
    <div className="page-stack">
      <FiltersBar />
      <QueryNotice error={q.error} pending={q.isPlaceholderData} />
      <Metrics data={q.data} />
      {q.data ? (
        <>
          <TrafficCalendar
            data={q.data}
            disabled={q.isPlaceholderData || !!q.error}
          />
          {q.data.total.unknown > 0 && (
            <p className="quality-note">
              {bytes(q.data.total.unknown)}{" "}
              的订阅归属待确认，可在归属管理中指定。
            </p>
          )}
          <div className="analysis-grid">
            <Trend
              key={[
                q.data.from,
                q.data.to,
                q.data.granularity,
                q.data.series_page,
              ].join("/")}
              data={q.data}
              disabled={q.isPlaceholderData || !!q.error}
              onPage={(index) => setPage({ scope, index })}
            />
            <Ranking
              data={q.data}
              disabled={q.isPlaceholderData || !!q.error}
            />
          </div>
        </>
      ) : (
        <Skeleton className="h-96 w-full rounded-2xl" />
      )}
    </div>
  );
}
