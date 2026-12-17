/**
 * デモ用の協力業者（架空）。単価はサンプル値です。
 * 実運用では「マスター → 協力業者」で実在の業者と単価表を登録してください。
 */
import type { Subcontractor, VendorPriceItem } from "../domain/types";
import { DEFAULT_ORDER_NOTES } from "../domain/suborder";

const p = (id: string, name: string, rule: VendorPriceItem["rule"], unit: string, unitPrice: number, mode: "sum" | "lump" = "sum"): VendorPriceItem => ({ id, name, rule, keywords: [], unit, unitPrice, mode });

export const SAMPLE_SUBCONTRACTORS: Subcontractor[] = [
  {
    id: "sub-sample-paint",
    name: "（サンプル）富士塗装",
    trades: ["塗装", "シーリング"],
    person: "担当 太郎",
    phone: "0555-00-0000",
    paymentTerms: "月末締め　翌月末払い",
    rate: 0,
    priceList: [
      p("vp-s1", "シーリング打替（目地部撤去打替）", "sealing-replace", "m", 300),
      p("vp-s2", "シーリング打増（コーナー/サッシ廻り）", "sealing-overlay", "m", 150),
      p("vp-s3", "高圧洗浄（屋根/外壁）", "wash", "㎡", 50),
      p("vp-s4", "外壁下地処理（養生含む）", "wall-prep", "㎡", 50),
      p("vp-s5", "外壁塗装（下塗り→中塗り→上塗り）", "wall-paint", "㎡", 1050),
      p("vp-s6", "屋根塗装（下塗り→中塗り→上塗り）", "roof-paint", "㎡", 900),
      p("vp-s7", "付帯部一式（軒天/樋/破風/水切/シャッターボックス/庇など）", "accessory", "式", 50000, "lump"),
      p("vp-s8", "基礎塗装工事一式", "foundation", "式", 20000, "lump"),
      p("vp-s9", "諸経費（現場管理費・廃材処分費・運搬費）", "always", "式", 10000, "lump"),
    ],
    standardNotes: [...DEFAULT_ORDER_NOTES],
    sortOrder: 1,
    active: true,
  },
  {
    id: "sub-sample-scaffold",
    name: "（サンプル）河口湖足場",
    trades: ["足場"],
    paymentTerms: "月末締め　翌月末払い",
    rate: 0,
    priceList: [p("vp-a1", "足場架払い（防犯足場）", "scaffold", "㎡", 480), p("vp-a2", "養生シート（飛散防止）", "scaffold-sheet", "㎡", 120), p("vp-a3", "昇降階段", "stairs", "基", 3000)],
    standardNotes: ["近隣の敷地・境界に配慮して架設してください。", "工事の増減ほか内容に変更等が発生した場合は、別途協議と致します。"],
    sortOrder: 2,
    active: true,
  },
];
