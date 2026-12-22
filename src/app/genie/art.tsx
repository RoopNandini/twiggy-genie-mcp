// Original illustrations share a dark ink outline and an offset ground shadow.
export function Dumpling() {
  return <svg aria-hidden="true" viewBox="0 0 170 120" width="148" fill="none" stroke="#183e33" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="84" cy="106" rx="49" ry="6" stroke="none" fill="#dce6d9"/>
    <g transform="rotate(-7 85 62)">
      <path d="M51 78q-20 10-23-6M120 73q17 4 18-16" strokeWidth="4"/>
      <path d="M133 59q-11-11-5-14 3-1 6 4-1-18 5-14 2 2 1 10 6-15 10-9 1 2-4 12 8-7 9-2 0 6-10 13-5 4-12 0" fill="#fff9ed"/>
      <path d="M66 88l-2 11-9 2M98 88l3 11 9 2" strokeWidth="5"/>
      <path d="M84 21C63 21 34 46 34 70Q34 96 82 95T130 72C131 54 104 21 84 21Z" fill="#fff8e6"/>
      <path d="M39 75q18 18 64 10 20-4 24-16 3 22-43 23-40 0-45-17" stroke="none" fill="#f6dfb5"/>
      <path d="M54 48q5-16 23-25M72 39l8-16m14 17-8-17m28 28q-5-16-25-28" strokeWidth="2.5"/>
      <path d="M82 24Q60 29 60 10q16-1 22 14 0-18 21-18-2 19-21 18Z" fill="#90c977"/>
      <path d="M62 60v5m40-5v5" strokeWidth="6"/>
      <path d="M74 67q8 10 16 0" />
      <path d="M48 70h8m53 0h8" stroke="#fa946e" strokeWidth="6"/>
    </g>
    <path d="M22 32v16m-8-8h16m92-31v10m-5-5h10" stroke="#e99b37" strokeWidth="3.5"/>
    <path d="M8 66l5 3m140 9-5 4" stroke="#83b597"/>
  </svg>;
}

export function Bag() {
  return <svg aria-hidden="true" viewBox="0 0 150 125" width="146" fill="none" stroke="#234b3d" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="73" cy="111" rx="52" ry="6" stroke="none" fill="#e5e7d9"/>
    <g transform="rotate(6 75 65)">
      <path d="M53 45V32a17 17 0 0 1 34 0v12" />
      <path d="M35 38h76l9 66-17 6H28z" fill="#ffda95"/>
      <path d="M111 38l-8 72 17-6z" fill="#e6a958"/>
      <path d="M35 38l9 5 9-5 9 5 9-5 9 5 9-5 10 5 12-5" fill="#fffdf7"/>
      <path d="M51 54v5a17 17 0 0 0 34 0v-5" />
      <circle cx="51" cy="54" r="1.6" fill="#234b3d"/><circle cx="85" cy="54" r="1.6" fill="#234b3d"/>
      <path d="M66 95q-17-2-15-14 14 0 15 14 0-17 17-17-1 14-17 17Z" fill="#73a872"/>
    </g>
    <path d="M16 44h10m-5-5v10m97-30h14m-7-7v14M14 77l6-2m110 0 6 4" stroke="#8db29a"/>
  </svg>;
}

export function Food({ kind }: { kind: number }) {
  return <svg aria-hidden="true" viewBox="0 0 80 72" width="78" fill="none" stroke="#293e32" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="40" cy="62" rx="26" ry="4" stroke="none" fill="#243d32" opacity=".09"/>
    {kind === 0 && <g transform="rotate(-9 40 40)">
      <ellipse cx="39" cy="43" rx="34" ry="17" fill="#fffcef"/>
      <ellipse cx="39" cy="43" rx="27" ry="12" fill="#9bc476"/>
      <path d="M16 41 53 18q8-2 13 12L30 51Z" fill="#f4b855"/>
      <ellipse cx="23" cy="46" rx="9" ry="5.6" transform="rotate(32 23 46)" fill="#c16f32"/>
      <path d="M27 35l15-9m1 4 10-6m-18 17 22-13" stroke="#b8702d"/>
      <path d="M45 43q0 12 10 12t9-12" fill="#fff7df"/><ellipse cx="54.5" cy="43" rx="9.5" ry="4" fill="#ee7750"/>
    </g>}
    {kind === 1 && <g>
      <path d="M12 37q1-14 12-12 5-13 16-7 11-4 17 7 12 1 10 12" fill="#ffda7d"/>
      <path d="M21 31l5-2m3-5 5-1m3 6 4-4m9 3 5 3" stroke="#b46d29"/>
      <path d="M8 35h64q-3 20-24 23v4H32v-4Q12 53 8 35Z" fill="#ed8867"/>
      <path d="M13 44h54M18 49h44" stroke="#fff3d0"/>
      <path d="M41 24Q22 23 24 10q17 0 17 14 4-19 20-17-2 16-20 17" fill="#83b56d"/>
    </g>}
    {kind === 2 && <g>
      <path d="M18 40Q3 18 24 13q16-5 19 9 7 16 25-2 3 27-21 33-18 4-29-13" fill="#ec704b"/>
      <path d="M16 31Q4 18 21 12q-3-6-13-3L7 5q11-6 19 6 11-2 16 10l-13-3-1 11-5-8Z" fill="#82b770"/>
      <path d="M24 38q9 11 22 9" stroke="#ffc3a3" strokeWidth="4"/>
      <path d="M55 12v8m-4-4h8m8 29 4 3" />
    </g>}
    {kind === 3 && <g>
      <path d="M13 36q-3-15 13-17 4-11 18-9 13 1 13 13 10 1 10 13" fill="#fff4dc"/>
      <path d="M27 32q2-14 16-13 14 1 15 16" fill="#f5a7ab"/>
      <path d="M18 33q1-12 12-9m8 5 4-3m5 3 3 1"/>
      <path d="M9 34h62q-1 15-26 19v5l9 3H26l9-3v-5Q12 51 9 34Z" fill="#95caba"/>
      <circle cx="31" cy="13" r="6" fill="#ee6a53"/><path d="M31 11q0-8 8-9"/>
    </g>}
  </svg>;
}
