-- W2: fail-soft delivery audit fields for scheduled sales intelligence digests.

alter table if exists sales_intel_digests
  add column if not exists delivered_at timestamptz;

alter table if exists sales_intel_digests
  add column if not exists delivery_error text;
