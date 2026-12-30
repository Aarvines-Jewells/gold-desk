// Marketing and HR department roles. Additive and safe to run on every start.
// Only the users.role check is widened. No UPDATE is issued against tickets
// or any other frozen table.

export const OS_SCHEMA_V4 = `
alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check
  check (role in (
    'owner','manager','counter','field','accountant',
    'area_manager','appraiser','compliance','treasury',
    'marketing','hr'
  ));
`;
