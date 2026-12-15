-- Rotina diária do Open Finance passa das 22:00 para as 06:00 de Brasília
-- (09:00 UTC). Medido em 14/12/2026: a Pluggy atualizou o Nubank PF às 22:10
-- e o Nubank PJ às 23:28 de Brasília, depois da rotina das 22:00, que por isso
-- trazia sempre o dia anterior dessas contas (e, desde decisions/0048, dos
-- cartões Nubank). Às 06:00 todas as conexões já atualizaram na noite anterior.
select cron.alter_job(
  job_id := (select jobid from cron.job where jobname = 'bank-sync-daily'),
  schedule := '0 9 * * *'
);
