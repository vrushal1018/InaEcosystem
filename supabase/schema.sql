-- Run this once in Supabase -> SQL Editor -> New Query

create table if not exists public.isw_proposals (
  slug text primary key,
  status text not null default 'draft',
  ref text,
  rev text,
  client_name text,
  project_title text,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.isw_acceptances (
  id text primary key,
  slug text not null,
  ref text,
  rev text,
  client_name text,
  client_email text,
  client_mobile text,
  works_total numeric,
  summary text,
  pdf_path text,
  data jsonb not null,
  received_at timestamptz not null default now()
);

create table if not exists public.isw_audit_logs (
  id text primary key,
  ts timestamptz not null default now(),
  actor text,
  action text not null,
  detail text,
  ip text
);

insert into storage.buckets (id, name, public)
values ('isw-files', 'isw-files', false)
on conflict (id) do nothing;
