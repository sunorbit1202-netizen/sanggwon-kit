"use client";

// ─────────────────────────────────────────────────────────────
// 편의점 자리 찾기
// 반경 안을 40m 간격 격자로 나누고, 점마다 점수를 매겨 높은 5곳을 지도에 찍습니다.
//   점수 = 손님 후보(150m 안) 60% + 기존 편의점과 떨어진 정도 40%
//   기존 편의점이 MIN_GAP(m)보다 가까운 점은 후보에서 뺍니다.
// 숫자와 가중치는 아래 상수에서 바로 고칠 수 있습니다. (AI를 부르지 않습니다)
// ─────────────────────────────────────────────────────────────

import { useEffect, useMemo } from "react";
import type * as MLGL from "maplibre-gl";

// maplibregl은 page.tsx에서 이미 window에 올려 둔 것을 씁니다

type S = { 이름: string; 대분류: string; 소분류: string; lon: number; lat: number };
type LL = [number, number];

const GRID = 40;          // 격자 간격(m)
const NEAR = 150;         // 손님 후보를 세는 거리(m)
const MIN_GAP = 100;      // 기존 편의점과 이보다 가까우면 제외(m)
const FAR_CAP = 300;      // 편의점과 이만큼 떨어지면 만점(m)
const SPACING = 120;      // 추천 자리끼리 최소 간격(m)
const TOP = 5;

// 손님이 될 만한 업종의 가중치 (대분류 기준)
const WEIGHT: Record<string, number> = { 숙박: 3, 교육: 1.5, 음식: 1, 보건의료: 0.5, 부동산: 0.3 };

function meters(a: LL, b: LL) {
  const R = 6371000, t = Math.PI / 180;
  const dLat = (b[1] - a[1]) * t, dLon = (b[0] - a[0]) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * t) * Math.cos(b[1] * t) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

type Spot = { pt: LL; score: number; gap: number; people: number; 숙박: number; 교육: number; 음식: number };

function findSpots(stores: S[], center: LL, radius: number): Spot[] {
  const cvs = stores.filter((s) => s.소분류.includes("편의점"));
  const others = stores.filter((s) => !s.소분류.includes("편의점"));
  const dLat = GRID / 110540, dLon = GRID / (111320 * Math.cos((center[1] * Math.PI) / 180));
  const n = Math.floor(radius / GRID);

  const raw: Omit<Spot, "score">[] = [];
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const pt: LL = [center[0] + i * dLon, center[1] + j * dLat];
    if (meters(center, pt) > radius) continue;
    const gap = cvs.length ? Math.min(...cvs.map((s) => meters(pt, [s.lon, s.lat]))) : 999;
    if (gap < MIN_GAP) continue;
    let people = 0, 숙박 = 0, 교육 = 0, 음식 = 0;
    for (const s of others) {
      if (meters(pt, [s.lon, s.lat]) > NEAR) continue;
      people += WEIGHT[s.대분류] ?? 0;
      if (s.대분류 === "숙박") 숙박++; else if (s.대분류 === "교육") 교육++; else if (s.대분류 === "음식") 음식++;
    }
    raw.push({ pt, gap, people, 숙박, 교육, 음식 });
  }
  const maxP = Math.max(1, ...raw.map((r) => r.people));
  const scored: Spot[] = raw.map((r) => ({ ...r, score: Math.round(60 * (r.people / maxP) + 40 * Math.min(r.gap, FAR_CAP) / FAR_CAP) }));
  scored.sort((a, b) => b.score - a.score);

  // 서로 너무 붙지 않게 골라 담기
  const picked: Spot[] = [];
  for (const s of scored) {
    if (picked.every((p) => meters(p.pt, s.pt) >= SPACING)) picked.push(s);
    if (picked.length === TOP) break;
  }
  return picked;
}

export function Convenience({ stores, center, radius, map }: { stores: S[]; center: LL; radius: number; map: MLGL.Map | null }) {
  const spots = useMemo(() => findSpots(stores, center, radius), [stores, center, radius]);
  const existing = stores.filter((s) => s.소분류.includes("편의점")).length;

  useEffect(() => {
    // 번호 마커를 지도에 올립니다. 탭을 옮기거나 다시 분석하면 지웁니다.
    if (!map) return;
    const markers = spots.map((s, i) => {
      const el = document.createElement("div");
      el.textContent = String(i + 1);
      el.style.cssText = "width:26px;height:26px;border-radius:50%;background:#d96b43;color:#fff;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;font:700 13px sans-serif";
      return new window.maplibregl.Marker({ element: el }).setLngLat(s.pt).addTo(map);
    });
    return () => markers.forEach((m) => m.remove());
  }, [map, spots]);

  if (stores.length < 20) return null;

  return (
    <section className="card">
      <h2>편의점 자리 찾기</h2>
      <p className="note">반경 안에 편의점이 {existing}곳 있습니다. 기존 편의점에서 {MIN_GAP}m 넘게 떨어지고, 주변 {NEAR}m 안에 손님 후보(고시원·학원·음식점 등)가 많은 순서입니다. 지도의 주황 번호를 보세요.</p>
      {spots.length === 0 && <div className="verdict mid">{MIN_GAP}m 넘게 비어 있는 자리가 없습니다. 이미 편의점이 촘촘해요.</div>}
      {spots.map((s, i) => (
        <button key={i} className="bar" style={{ cursor: "pointer" }} onClick={() => map?.flyTo({ center: s.pt, zoom: 17.5 })}>
          <span className="name"><i style={{ background: "#d96b43" }} />{i + 1}번 자리</span>
          <span className="track"><span style={{ width: `${s.score}%`, background: "#d96b43" }} /></span>
          <span className="n">{s.score}<small>점</small></span>
        </button>
      ))}
      {spots.length > 0 && (
        <ol className="top">
          {spots.map((s, i) => (
            <li key={i}>
              <span>{i + 1}번 · 편의점 {s.gap >= 999 ? "없음" : `${Math.round(s.gap)}m`} · 고시원·숙박 {s.숙박} · 학원 {s.교육} · 음식점 {s.음식}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="note">
        가게 위치만 보고 격자로 찍은 1차 후보라, 실제로는 건물·도로 위일 수 있어요. 그 근처에서 빈 점포(1층, 큰길 쪽)를 찾아보세요. 유동인구, 임대료, 가게 면적, 편의점 본사 출점 제한 거리는 안 봤습니다.
      </p>
    </section>
  );
}
