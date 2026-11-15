-- =====================================================================
-- NISHIYAMA OS  本番データベース定義（PostgreSQL / Supabase）
-- 既存システム（スマートストック等）とは別の Supabase プロジェクトに作成する。
-- 開発・検証・本番で別プロジェクトとし、実顧客データは本番のみ。
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- 組織・ユーザー ----------
create table stores (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create type user_role as enum ('admin', 'manager', 'sales', 'construction');

create table users (
  id uuid primary key,                       -- = auth.users.id
  store_id uuid not null references stores(id),
  name text not null,
  role user_role not null default 'sales',
  title text,
  email text,
  phone text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table company_profile (
  id int primary key default 1 check (id = 1),
  company_name text not null,
  brand_name text not null,
  postal_code text, address text, tel text, fax text,
  invoice_number text,
  logo_path text,                            -- Storage のパス
  report_footer_note text,
  estimate_note text,
  updated_at timestamptz not null default now()
);

-- ---------- 顧客・物件・案件（共通ID） ----------
create table customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(id),
  name text not null,
  kana text, phone text, email text, postal_code text, address text, note text,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on customers (store_id, kana);

create table properties (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete restrict,
  name text not null,
  address text not null,
  building_type text, structure text,
  built_year int, floors int,
  roof_material text, wall_material text, paint_history text,
  total_floor_area numeric(10,2),
  -- 積算数量 {"wallArea":{"value":169.06,"source":"CAD"}, ...}
  quantities jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create type case_status as enum ('問合せ','現地調査','診断書作成','見積作成','提出済','商談中','契約','施工中','完工','失注');

create table cases (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores(id),
  customer_id uuid not null references customers(id),
  property_id uuid not null references properties(id),
  title text not null,
  status case_status not null default '問合せ',
  sales_user_id uuid references users(id),
  construction_user_id uuid references users(id),
  inquiry_date date, survey_date date,
  memo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on cases (store_id, status);
create index on cases (sales_user_id);

create table external_refs (
  id uuid primary key default gen_random_uuid(),
  entity text not null check (entity in ('customer','property','case','estimate')),
  entity_id uuid not null,
  system text not null check (system in ('genba_pocket','paint_brain','smart_stock','coatex','andon')),
  external_id text not null,
  synced_at timestamptz,
  unique (entity, entity_id, system)
);

-- ---------- 現地調査 ----------
create table surveys (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null unique references cases(id) on delete cascade,
  survey_date date not null,
  surveyor_id uuid references users(id),
  weather text,
  overall_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table survey_parts (
  survey_id uuid not null references surveys(id) on delete cascade,
  part text not null,                         -- wall/roof/sealing/...
  status text not null default '未調査' check (status in ('未調査','調査中','調査済','対象外')),
  checks jsonb not null default '{}'::jsonb,  -- {"wall-crack":{"presence":"有","rating":4,"value":"0.5"}}
  note text not null default '',
  voice_notes jsonb not null default '[]'::jsonb,
  primary key (survey_id, part)
);

create table media (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id) on delete cascade,
  kind text not null check (kind in ('photo','video','audio','drawing')),
  storage_path text not null,                 -- 非公開バケット
  annotated_storage_path text,                -- 書き込み後（原本は保持）
  mime_type text not null,
  file_name text,
  part text, direction text,
  deterioration_types text[] not null default '{}',
  caption text not null default '',
  taken_at timestamptz, uploaded_at timestamptz not null default now(),
  uploaded_by uuid references users(id),
  use_in_report boolean not null default true,
  transcript text,
  width int, height int
);
create index on media (case_id, part);

-- ---------- 劣化所見（AI候補と確定を区別） ----------
create table findings (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id) on delete cascade,
  media_id uuid references media(id) on delete set null,
  part text not null,
  type text not null,
  severity smallint not null check (severity between 1 and 5),
  confidence numeric(3,2),
  evidence text not null default '',
  uncertainty text,
  additional_checks text[] not null default '{}',
  location text,
  source text not null check (source in ('AI','担当者')),
  ai_mode text check (ai_mode in ('claude','demo')),
  status text not null default '候補' check (status in ('候補','承認','修正済','却下')),
  reviewed_by uuid references users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  -- AIの候補は担当者レビューなしに確定状態にならない
  check (source <> 'AI' or status = '候補' or reviewed_by is not null)
);

-- ---------- 診断報告書（版管理・承認） ----------
create table reports (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id) on delete cascade,
  version int not null,
  status text not null default '下書き' check (status in ('下書き','承認待ち','確定')),
  orientation text not null default 'portrait' check (orientation in ('portrait','landscape')),
  title text not null,
  report_date date not null,
  ratings jsonb not null default '{}'::jsonb,
  generated_by text not null check (generated_by in ('AI','テンプレート','手入力')),
  ai_mode text,
  pdf_path text,                               -- 確定時のPDF（改ざん防止のため保存）
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  approved_by uuid references users(id),
  approved_at timestamptz,
  unique (case_id, version),
  check (status <> '確定' or approved_by is not null)
);

create table report_sections (
  report_id uuid not null references reports(id) on delete cascade,
  key text not null,
  sort_order int not null,
  title text not null,
  body text not null default '',
  photo_ids uuid[] not null default '{}',
  include boolean not null default true,
  primary key (report_id, key)
);

-- ---------- 見積マスター ----------
create table work_items (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  category text not null,
  name text not null,
  spec text[] not null default '{}',
  unit text not null,
  unit_price numeric(12,0) not null,
  cost_material numeric(12,0) not null default 0,
  cost_labor numeric(12,0) not null default 0,
  cost_subcontract numeric(12,0) not null default 0,
  qty_key text,
  productivity numeric(8,4),                   -- 歩掛（人工/単位）
  active boolean not null default true
);

create table paints (
  id uuid primary key default gen_random_uuid(),
  maker text not null, name text not null,
  role text not null check (role in ('下塗','上塗')),
  target text not null check (target in ('外壁','屋根','付帯')),
  resin text, description text, durability text,
  coats smallint not null default 2,
  can_kg numeric(6,2) not null,
  coverage_min numeric(6,3) not null,
  coverage_max numeric(6,3) not null,
  price_per_can numeric(12,0) not null,
  cost_per_can numeric(12,0) not null,
  loss_rate numeric(4,3) not null default 0.05,
  smart_stock_item_code text,                  -- スマートストック品目との対応
  active boolean not null default true
);

create table plan_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null, color text not null, description text,
  wall_paint_ids uuid[] not null, roof_paint_ids uuid[] not null,
  wall_labor_item_id uuid references work_items(id),
  roof_labor_item_id uuid references work_items(id),
  warranty_wall_years int not null, warranty_roof_years int not null,
  durability_text text, sort_order int not null default 0,
  active boolean not null default true
);

create table estimate_settings (
  id int primary key default 1 check (id = 1),
  tax_rate numeric(4,3) not null default 0.10,
  tax_rounding text not null default 'floor',
  line_rounding text not null default 'floor',
  can_decimals int not null default 2,
  discount_unit int not null default 10000,
  margin_warn_below numeric(4,3) not null default 0.30,
  margin_block_below numeric(4,3) not null default 0.20,
  loan_rate numeric(6,5) not null default 0.03375,
  loan_months int[] not null default '{60,84,120}',
  valid_days int not null default 31
);

create table price_history (
  id uuid primary key default gen_random_uuid(),
  master_type text not null,
  master_id uuid,
  master_name text not null,
  field text not null,
  old_value text, new_value text, reason text,
  changed_by uuid references users(id),
  changed_at timestamptz not null default now()
);

-- ---------- 見積（版管理・承認） ----------
create table estimates (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id) on delete cascade,
  number text not null,
  revision int not null default 1,
  parent_id uuid references estimates(id),
  title text not null,
  status text not null default '下書き' check (status in ('下書き','承認待ち','承認済','差戻し','提出済','失効')),
  work_type text,
  issue_date date not null, valid_until date not null,
  instruction text,
  parse_notes text[] not null default '{}',
  linked_report_id uuid references reports(id),
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  approved_by uuid references users(id), approved_at timestamptz,
  reject_reason text,
  unique (number, revision),
  check (status not in ('承認済','提出済') or approved_by is not null)
);

create table estimate_plans (
  id uuid primary key default gen_random_uuid(),
  estimate_id uuid not null references estimates(id) on delete cascade,
  template_id uuid references plan_templates(id),
  name text not null, color text, sort_order int not null default 0,
  discount_mode text not null default 'none' check (discount_mode in ('none','amount','roundDown')),
  discount_amount numeric(12,0) not null default 0,
  discount_unit int not null default 10000,
  warranty jsonb not null default '[]'::jsonb
);

create table estimate_lines (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references estimate_plans(id) on delete cascade,
  sort_order int not null,
  category text not null,
  name text not null,
  spec text[] not null default '{}',
  qty numeric(12,2),                           -- null = 未確定
  unit text not null,
  unit_price numeric(12,0),                    -- null = 未確定
  cost_unit_price numeric(12,0),
  origin text not null check (origin in ('マスター','手入力','AI提案','診断連携')),
  confirmed boolean not null default false,
  confirmed_by uuid references users(id),
  qty_source text,
  work_item_id uuid references work_items(id),
  paint_id uuid references paints(id),
  note text
);

create table estimate_line_findings (
  line_id uuid not null references estimate_lines(id) on delete cascade,
  finding_id uuid not null references findings(id) on delete cascade,
  primary key (line_id, finding_id)
);

-- 承認依頼・承認の前提：未確定・未確認の明細がないこと（金額はアプリの計算エンジンで算出し確定時に保存）
create table estimate_plan_totals (
  plan_id uuid primary key references estimate_plans(id) on delete cascade,
  gross numeric(14,0) not null, discount numeric(14,0) not null,
  net numeric(14,0) not null, tax numeric(14,0) not null, total numeric(14,0) not null,
  cost numeric(14,0), profit numeric(14,0), margin numeric(6,4),
  computed_at timestamptz not null default now()
);

-- ---------- 将来：契約・発注（データ構造のみ） ----------
create table contracts (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id),
  estimate_id uuid not null references estimates(id),
  plan_id uuid not null references estimate_plans(id),
  contract_date date, amount numeric(14,0),
  status text not null default '下書き',
  created_at timestamptz not null default now()
);

create table purchase_order_drafts (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references cases(id),
  estimate_id uuid references estimates(id),
  plan_id uuid references estimate_plans(id),
  supplier text,
  status text not null default '案' check (status in ('案','承認待ち','承認済','発注済','取消')),
  created_at timestamptz not null default now(),
  approved_by uuid references users(id), approved_at timestamptz,
  ordered_at timestamptz,
  -- 承認なしで発注確定しない
  check (status not in ('承認済','発注済') or approved_by is not null)
);

create table purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references purchase_order_drafts(id) on delete cascade,
  paint_id uuid references paints(id),
  item_name text not null,
  area numeric(10,2), coverage numeric(6,3),
  theoretical_cans numeric(8,2), loss_rate numeric(4,3),
  order_qty numeric(8,2) not null,
  stock_qty numeric(8,2), shortage_qty numeric(8,2)
);

-- ---------- 監査・AI利用 ----------
create table audit_logs (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid references users(id),
  action text not null, entity text not null, entity_id text, detail text,
  ip inet
);
create index on audit_logs (at desc);

create table ai_usage (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid references users(id),
  case_id uuid references cases(id),
  feature text not null, mode text not null, model text,
  input_tokens int not null default 0, output_tokens int not null default 0,
  cost_usd numeric(10,4) not null default 0
);

-- =====================================================================
-- 行レベルセキュリティ（顧客・案件単位のアクセス制御）
-- =====================================================================
create or replace function current_app_user() returns users
language sql stable security definer set search_path = public as $$
  select * from users where id = auth.uid()
$$;

create or replace function has_role(roles user_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from users where id = auth.uid() and active and role = any(roles))
$$;

-- 案件を見られるか：管理者・店長は同一店舗の全案件、それ以外は担当案件のみ
create or replace function can_access_case(c_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from cases c join users u on u.id = auth.uid() and u.active
    where c.id = c_id and c.store_id = u.store_id
      and (u.role in ('admin','manager') or c.sales_user_id = u.id or c.construction_user_id = u.id)
  )
$$;

alter table customers enable row level security;
alter table properties enable row level security;
alter table cases enable row level security;
alter table surveys enable row level security;
alter table survey_parts enable row level security;
alter table media enable row level security;
alter table findings enable row level security;
alter table reports enable row level security;
alter table report_sections enable row level security;
alter table estimates enable row level security;
alter table estimate_plans enable row level security;
alter table estimate_lines enable row level security;
alter table estimate_plan_totals enable row level security;
alter table work_items enable row level security;
alter table paints enable row level security;
alter table price_history enable row level security;
alter table audit_logs enable row level security;

create policy cases_rw on cases for all
  using (can_access_case(id))
  with check (store_id = (current_app_user()).store_id);

create policy customers_r on customers for select
  using (exists (select 1 from cases c where c.customer_id = customers.id and can_access_case(c.id))
         or has_role(array['admin','manager']::user_role[]));
create policy customers_w on customers for all
  using (store_id = (current_app_user()).store_id)
  with check (store_id = (current_app_user()).store_id);

create policy properties_rw on properties for all
  using (exists (select 1 from cases c where c.property_id = properties.id and can_access_case(c.id))
         or has_role(array['admin','manager']::user_role[]));

create policy surveys_rw on surveys for all using (can_access_case(case_id));
create policy survey_parts_rw on survey_parts for all using (exists (select 1 from surveys s where s.id = survey_id and can_access_case(s.case_id)));
create policy media_rw on media for all using (can_access_case(case_id));
create policy findings_rw on findings for all using (can_access_case(case_id));
create policy reports_rw on reports for all using (can_access_case(case_id));
create policy report_sections_rw on report_sections for all using (exists (select 1 from reports r where r.id = report_id and can_access_case(r.case_id)));
create policy estimates_rw on estimates for all using (can_access_case(case_id));
create policy estimate_plans_rw on estimate_plans for all using (exists (select 1 from estimates e where e.id = estimate_id and can_access_case(e.case_id)));
create policy estimate_lines_rw on estimate_lines for all using (exists (select 1 from estimate_plans p join estimates e on e.id = p.estimate_id where p.id = plan_id and can_access_case(e.case_id)));

-- 粗利情報は管理者・店長のみ
create policy plan_totals_r on estimate_plan_totals for select using (has_role(array['admin','manager']::user_role[]));

-- 単価マスター：全員閲覧可、変更は管理者のみ
create policy work_items_r on work_items for select using (auth.uid() is not null);
create policy work_items_w on work_items for insert with check (has_role(array['admin']::user_role[]));
create policy work_items_u on work_items for update using (has_role(array['admin']::user_role[]));
create policy paints_r on paints for select using (auth.uid() is not null);
create policy paints_w on paints for insert with check (has_role(array['admin']::user_role[]));
create policy paints_u on paints for update using (has_role(array['admin']::user_role[]));
create policy price_history_r on price_history for select using (has_role(array['admin','manager']::user_role[]));
create policy audit_r on audit_logs for select using (has_role(array['admin','manager']::user_role[]));

-- 原価列はビューで隠す（営業・施工管理には原価なしのビューを使わせる）
create view estimate_lines_public with (security_invoker = true) as
  select id, plan_id, sort_order, category, name, spec, qty, unit, unit_price, origin, confirmed, qty_source, work_item_id, paint_id, note
  from estimate_lines;

-- 単価変更の自動履歴
create or replace function log_work_item_price() returns trigger language plpgsql security definer as $$
begin
  if new.unit_price is distinct from old.unit_price then
    insert into price_history(master_type, master_id, master_name, field, old_value, new_value, changed_by)
    values ('workItem', new.id, new.name, 'unit_price', old.unit_price::text, new.unit_price::text, auth.uid());
  end if;
  return new;
end $$;
create trigger trg_work_item_price after update on work_items for each row execute function log_work_item_price();

create or replace function log_paint_price() returns trigger language plpgsql security definer as $$
begin
  if new.price_per_can is distinct from old.price_per_can or new.cost_per_can is distinct from old.cost_per_can then
    insert into price_history(master_type, master_id, master_name, field, old_value, new_value, changed_by)
    values ('paint', new.id, new.name, 'price/cost', old.price_per_can || '/' || old.cost_per_can, new.price_per_can || '/' || new.cost_per_can, auth.uid());
  end if;
  return new;
end $$;
create trigger trg_paint_price after update on paints for each row execute function log_paint_price();
