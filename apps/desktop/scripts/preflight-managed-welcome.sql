-- Run using the managed billing worker's database login before live signup QA.
-- This checks the enrollment dependency without creating an account or a key.
begin read only;

do $preflight$
declare
  enrollment regprocedure;
begin
  if current_user <> 'atum_gateway_billing' then
    raise exception 'Run the managed welcome preflight as the billing worker';
  end if;
  if not has_schema_privilege(current_user, 'atum_private', 'USAGE') then
    raise exception 'Managed welcome unavailable: billing worker cannot use the enrollment schema';
  end if;
  enrollment := to_regprocedure('atum_private.hermes_runtime_enrollment_allowed(uuid,uuid,text)');
  if enrollment is null then
    raise exception 'Managed welcome unavailable: billing enrollment function is missing';
  end if;
  if not has_function_privilege(current_user, enrollment, 'EXECUTE') then
    raise exception 'Managed welcome unavailable: billing worker cannot call its enrollment function';
  end if;
end
$preflight$;

rollback;
