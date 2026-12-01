import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoomView, ServerMessage } from "../shared/protocol.js";
import { shipCells, radarArea, scanCells, torpedoArea, type Placement } from "../shared/rules.js";
import { Room, type Player } from "../server/room.js";
import { chooseAction, createBot } from "../server/bot.js";

const fleet: Placement[] = [
  { type: "carrier", x: 0, y: 0, dir: "h" },
  { type: "battleship", x: 0, y: 2, dir: "h" },
  { type: "submarine", x: 0, y: 4, dir: "h" },
  { type: "patrol", x: 0, y: 6, dir: "h" },
];

function player(name: string) {
  const inbox: ServerMessage[] = [];
  const p: Player = { id: name, token: name, name, send: (m) => inbox.push(m), room: null };
  return p;
}

function setup() {
  const room = new Room("ABCDEF", () => {}, 1000);
  const a = player("Ali");
  const b = player("Ayşe");
  room.join(a);
  room.join(b);
  room.placeFleet(a, fleet);
  room.placeFleet(b, fleet);
  return { room, a, b };
}

afterEach(() => vi.useRealTimers());

describe("Alan hesapları", () => {
  it("radar 4x4 alanı tarar ve tahta dışına taşmaz", () => {
    expect(radarArea(0, 0)).toHaveLength(16);
    const edge = radarArea(9, 9);
    expect(edge).toHaveLength(16);
    expect(edge.every(([x, y]) => x >= 6 && y >= 6 && x <= 9 && y <= 9)).toBe(true);
  });

  it("torpido 3x3 alanı vurur, köşede içeri kayar", () => {
    expect(torpedoArea(5, 5)).toHaveLength(9);
    const corner = torpedoArea(0, 0);
    expect(corner.every(([x, y]) => x <= 2 && y <= 2)).toBe(true);
  });

  it("scanCells yalnızca gemi olan kareleri döner", () => {
    expect(scanCells(fleet, radarArea(0, 0))).toHaveLength(8); // 4 uçak gemisi + 4 muhrip karesi
    expect(scanCells(fleet, radarArea(6, 6))).toHaveLength(0);
  });
});

describe("Radar ve torpido", () => {
  it("her oyuncu 3 radar ve 2 torpido ile başlar", () => {
    const { room, a } = setup();
    expect(room.viewFor(a).you.weapons).toEqual({ radar: 3, torpedo: 2 });
  });

  it("radar bulunan gemi karelerini gösterir, hakkı düşürür ve sırayı geçirir", () => {
    const { room, a, b } = setup();
    expect(room.radar(a, 0, 0)).toBeNull();
    const v = room.viewFor(a);
    expect(v.myScans[0].found).toHaveLength(8);
    expect(v.you.weapons.radar).toBe(2);
    expect(v.turn).toBe("opponent");
    expect(room.viewFor(b).scansAtMe).toHaveLength(1);
  });

  it("radar hakkı bitince kullanılamaz", () => {
    const { room, a, b } = setup();
    for (let i = 0; i < 3; i++) {
      expect(room.radar(a, 0, 0)).toBeNull();
      room.fire(b, 9, i);
    }
    expect(room.radar(a, 0, 0)).toBe("Radar hakkın kalmadı.");
  });

  it("torpido 3x3 alandaki tüm karelere ateş eder", () => {
    const { room, a } = setup();
    expect(room.torpedo(a, 1, 1)).toBeNull();
    const v = room.viewFor(a);
    expect(v.myShots).toHaveLength(9);
    expect(v.myShots.filter((s) => s.outcome !== "miss")).toHaveLength(6);
    expect(v.you.weapons.torpedo).toBe(1);
  });

  it("sıra rakipteyken özel silah kullanılamaz", () => {
    const { room, b } = setup();
    expect(room.radar(b, 0, 0)).toBe("Sıra sende değil.");
    expect(room.torpedo(b, 0, 0)).toBe("Sıra sende değil.");
  });

  it("yeni turda haklar yenilenir", () => {
    const { room, a, b } = setup();
    room.torpedo(a, 1, 1);
    room.radar(b, 0, 0);
    // Ali tüm filoyu batırır, Ayşe arada boş karelere ateş eder.
    let miss = 0;
    for (const p of fleet) for (const [x, y] of shipCells(p)) {
      if (room.phase !== "playing") break;
      if (room.viewFor(a).myShots.some((s) => s.x === x && s.y === y)) continue;
      if (room.viewFor(a).turn !== "you") room.fire(b, 9, miss++);
      room.fire(a, x, y);
    }
    expect(room.phase).toBe("finished");
    room.requestRematch(a);
    room.requestRematch(b);
    expect(room.viewFor(a).you.weapons).toEqual({ radar: 3, torpedo: 2 });
  });
});

describe("Bilgisayar rakip", () => {
  it("vurduğu geminin komşusuna ateş eder", () => {
    const { room, a } = setup();
    room.fire(a, 4, 4); // isabet yok, sıra Ayşe'de
    const v = room.viewFor(a);
    const view: RoomView = {
      ...v,
      turn: "you",
      you: { ...v.you, weapons: { radar: 0, torpedo: 0 } },
      myShots: [{ x: 5, y: 5, outcome: "hit" }],
      myScans: [],
      enemySunk: [],
    };
    const action = chooseAction(view, () => 0);
    expect(action.kind).toBe("fire");
    expect(Math.abs(action.x - 5) + Math.abs(action.y - 5)).toBe(1);
  });

  it("insana karşı tam bir maçı kendi başına oynar ve bitirir", () => {
    vi.useFakeTimers();
    const room = new Room("BOT123", () => {}, 1000);
    const human = player("Ali");
    const bot = createBot(10);
    room.join(human);
    room.join(bot);
    room.placeFleet(human, fleet);
    vi.advanceTimersByTime(50);
    expect(room.phase).toBe("playing");
    // İnsan hep boş karelere ateş eder, bilgisayar kazanana kadar oynar.
    let i = 0;
    while (room.phase === "playing" && i < 200) {
      const v = room.viewFor(human);
      if (v.turn === "you") {
        const x = i % 5 + 5;
        const y = Math.floor(i / 5) % 10;
        i++;
        if (!v.myShots.some((s) => s.x === x && s.y === y)) room.fire(human, x, y);
      }
      vi.advanceTimersByTime(20);
    }
    expect(room.phase).toBe("finished");
    expect(room.viewFor(human).winner).toBe("opponent");
    const used = room.viewFor(human).opponent!.weapons;
    expect(used.radar + used.torpedo).toBeLessThan(5);
  });

  it("insan odadan çıkınca bilgisayar da çıkar ve oda kapanır", () => {
    let closed = false;
    const room = new Room("BOT124", () => (closed = true), 1000);
    const human = player("Ali");
    const bot = createBot(10);
    room.join(human);
    room.join(bot);
    room.leave(human);
    expect(closed).toBe(true);
    expect(bot.room).toBeNull();
  });
});
