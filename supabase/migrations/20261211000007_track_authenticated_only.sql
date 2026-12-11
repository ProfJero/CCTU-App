-- Analytics counters may only be bumped by signed-in users (stops anonymous metric inflation).
-- log_client_error stays open to anon so login-page crashes are still reported (capped at 200/day).
revoke execute on function public.track(text) from anon;
