import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { asRole, createSchema, denied, id, identities, orgA, orgB } from './schema-harness.mjs';

let db;
const joiningUser = id(9,30);
const deviceUser = id(9,20);
const otherDeviceUser = id(9,21);
before(async () => {
  ({db} = await createSchema());
  await db.query("insert into auth.users(id,email) values($1,'joining@example.test'),($2,'device@example.test'),($3,'other-device@example.test')",[joiningUser,deviceUser,otherDeviceUser]);
  await db.query("update pod_devices set auth_user_id=$1,paired_at=now(),device_token_hash=repeat('a',64),realtime_enabled=true where id=$2",[deviceUser,id(3,1)]);
  await db.query("update pod_devices set auth_user_id=$1,paired_at=now(),device_token_hash=repeat('b',64),realtime_enabled=true where id=$2",[otherDeviceUser,id(3,2)]);
  await db.exec("insert into realtime.messages(extension,event,payload) values('broadcast',null,'{}'),('presence',null,'{}')");
});
after(async () => { await db?.close(); });

// Switch inside an existing rollback-only transaction to reproduce the separate
// dashboard invitation write -> service-role claim path with real SQL triggers.
async function switchRole(identity,role = 'authenticated',claims = {}) {
  assert.ok(['authenticated','service_role'].includes(role));
  await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:identity?.user,role,...claims})]);
  await db.exec(`set local role ${role}`);
}
const memberInsert = 'insert into organization_members(organization_id,user_id,role) values($1,$2,$3) returning role';
const claim = `insert into organization_members(organization_id,user_id,role) values($1,$2,$3)
  on conflict(organization_id,user_id) do update set role=excluded.role returning role`;
const invite = `insert into pending_invitations(organization_id,email,role,invited_by,expires_at)
  values($1,$2,$3,$4,now()+interval '1 day') returning id,invited_by,role_authorized_by`;

test('B7 admin cannot self-promote, grant owner, edit/delete owner, or change own role',async () => {
  await asRole(db,identities.admin,async () => {
    await denied(db,"update organization_members set role='super_admin' where user_id=auth.uid()");
    await denied(db,"update organization_members set role='station_manager' where user_id=auth.uid()");
    await denied(db,memberInsert,[orgA,joiningUser,'super_admin']);
    await denied(db,"update organization_members set role='super_admin' where user_id=$1",[identities.operator.user]);
    await denied(db,"update organization_members set display_name='Owner overwrite' where user_id=$1",[identities.superAdmin.user]);
    await denied(db,'delete from organization_members where user_id=$1',[identities.superAdmin.user]);
    await denied(db,'delete from organization_members where user_id=auth.uid()');
    assert.equal((await db.query('select role from organization_members where user_id=auth.uid()')).rows[0].role,'admin');
  });
});

test('B7 admin retains ordinary team management and display-name editing',async () => {
  await asRole(db,identities.admin,async () => {
    assert.equal((await db.query(memberInsert,[orgA,joiningUser,'admin'])).rows[0].role,'admin');
    assert.equal((await db.query("update organization_members set display_name='Self name' where user_id=auth.uid() returning display_name")).rows[0].display_name,'Self name');
    assert.equal((await db.query("update organization_members set role='admin' where user_id=$1 returning role",[identities.operator.user])).rows[0].role,'admin');
    assert.equal((await db.query('delete from organization_members where user_id=$1 returning user_id',[joiningUser])).rows.length,1);
  });
});

test('B7 member identity cannot be rewritten to impersonate an owner',async () => {
  await asRole(db,identities.admin,async () => {
    await denied(db,'update organization_members set user_id=$1 where user_id=auth.uid()',[joiningUser]);
    await denied(db,'update organization_members set organization_id=$1 where user_id=auth.uid()',[orgB]);
  });
});

test('B7 non-admin and foreign-admin callers cannot grant memberships or invitations',async () => {
  for (const identity of [identities.ordinary,identities.operator,identities.otherAdmin]) {
    await asRole(db,identity,async () => {
      await denied(db,memberInsert,[orgA,joiningUser,'admin']);
      await denied(db,invite,[orgA,'joining@example.test','admin',identities.platformOwner.user]);
    });
  }
});

test('B7 last concrete owner survives platform-owner and service-role deletion',async () => {
  for (const [identity,role] of [[identities.platformOwner,'authenticated'],[null,'service_role']]) {
    await asRole(db,identity,async () => {
      await denied(db,'delete from organization_members where organization_id=$1 and user_id=$2',[orgA,identities.superAdmin.user],['23514']);
      assert.equal((await db.query("select count(*)::integer as n from organization_members where organization_id=$1 and role='super_admin'",[orgA])).rows[0].n,1);
    },{role});
  }
});

test('B7 owner cannot self-demote; platform owner cannot demote the last tenant owner',async () => {
  await asRole(db,identities.superAdmin,async () => {
    await denied(db,"update organization_members set role='admin' where user_id=auth.uid()");
  });
  await asRole(db,identities.platformOwner,async () => {
    await denied(db,"update organization_members set role='admin' where user_id=$1",[identities.superAdmin.user],['23514']);
  });
});

test('B7 owners can add an owner then remove another; bulk removal cannot orphan the org',async () => {
  await asRole(db,identities.platformOwner,async () => {
    assert.equal((await db.query(memberInsert,[orgA,joiningUser,'super_admin'])).rows[0].role,'super_admin');
    await denied(db,"delete from organization_members where organization_id=$1 and role='super_admin'",[orgA],['23514']);
    assert.equal((await db.query('delete from organization_members where user_id=$1 returning user_id',[identities.superAdmin.user])).rows.length,1);
    await denied(db,"update organization_members set role='admin' where user_id=$1",[joiningUser],['23514']);
  });
});

test('B7 hidden platform owner can bootstrap an ownerless org without becoming a member',async () => {
  await asRole(db,identities.platformOwner,async () => {
    await db.query(memberInsert,[orgB,joiningUser,'super_admin']);
    assert.deepEqual((await db.query('select * from organization_members where user_id=auth.uid()')).rows,[]);
    assert.equal((await db.query("select role from organization_members where organization_id=$1 and user_id=$2",[orgB,joiningUser])).rows[0].role,'super_admin');
  });
});

test('B7 membership mutation writes the organization serialization row',async () => {
  await asRole(db,identities.admin,async () => {
    const before = (await db.query('select xmin::text as version from organizations where id=$1',[orgA])).rows[0].version;
    await db.query("update organization_members set display_name='Serialized edit' where user_id=$1",[identities.operator.user]);
    const after = (await db.query('select xmin::text as version from organizations where id=$1',[orgA])).rows[0].version;
    assert.notEqual(after,before);
  });
});

test('B7 whole organization deletion still cascades its last-owner membership',async () => {
  await asRole(db,identities.platformOwner,async () => {
    // Use an otherwise-empty org to isolate the owner guard from unrelated
    // existing booking foreign keys that govern deleting operational orgs.
    const disposable = id(1,30);
    await db.query("insert into organizations(id,name,slug) values($1,'Disposable','disposable')",[disposable]);
    await db.query(memberInsert,[disposable,joiningUser,'super_admin']);
    assert.equal((await db.query('delete from organizations where id=$1 returning id',[disposable])).rows.length,1);
  });
});

test('B7 admin cannot issue or alter a privileged invitation',async () => {
  await asRole(db,identities.superAdmin,async () => {
    const privileged = (await db.query(invite,[orgA,'joining@example.test','super_admin',identities.superAdmin.user])).rows[0].id;
    await switchRole(identities.admin);
    await denied(db,invite,[orgA,'another@example.test','super_admin',identities.platformOwner.user]);
    await denied(db,"update pending_invitations set role='super_admin' where email='invite1@example.test'");
    for (const sql of [
      "update pending_invitations set email='stolen@example.test' where id=$1",
      "update pending_invitations set role='admin' where id=$1",
      "update pending_invitations set token='stolen-token' where id=$1",
      'delete from pending_invitations where id=$1',
    ]) await denied(db,sql,[privileged]);
  });
});

test('B7 invitation attestation ignores forged issuer and permits the real ordinary claim path',async () => {
  await asRole(db,identities.admin,async () => {
    const row = (await db.query(invite,[orgA,'joining@example.test','admin',identities.platformOwner.user])).rows[0];
    assert.equal(row.invited_by,identities.admin.user);
    assert.equal(row.role_authorized_by,identities.admin.user);
    await db.query('update pending_invitations set role_authorized_by=$1 where id=$2',[identities.platformOwner.user,row.id]);
    assert.equal((await db.query('select role_authorized_by from pending_invitations where id=$1',[row.id])).rows[0].role_authorized_by,identities.admin.user);
    await switchRole(null,'service_role');
    assert.equal((await db.query(claim,[orgA,joiningUser,'admin'])).rows[0].role,'admin');
    await db.query('update pending_invitations set claimed_at=now() where id=$1',[row.id]);
    assert.equal((await db.query('select role_authorized_by from pending_invitations where id=$1',[row.id])).rows[0].role_authorized_by,identities.admin.user);
  });
});

test('B7 service-role upsert cannot downgrade an owner through an admin invitation',async () => {
  await asRole(db,identities.admin,async () => {
    await db.query(invite,[orgA,'superadmin@example.test','admin',identities.admin.user]);
    await switchRole(null,'service_role');
    await denied(db,claim,[orgA,identities.superAdmin.user,'admin']);
  });
});

test('B7 unverified historical, expired, claimed, and wrong-role invitations cannot grant membership',async () => {
  await asRole(db,identities.superAdmin,async () => {
    const row = (await db.query(invite,[orgA,'joining@example.test','super_admin',identities.superAdmin.user])).rows[0];
    await db.query("update pending_invitations set expires_at=now()-interval '1 second' where id=$1",[row.id]);
    await switchRole(null,'service_role');
    await denied(db,claim,[orgA,joiningUser,'super_admin']);
    await denied(db,claim,[orgA,joiningUser,'admin']);
    await switchRole(identities.superAdmin);
    await db.query("update pending_invitations set expires_at=now()+interval '1 day',claimed_at=now() where id=$1",[row.id]);
    await switchRole(null,'service_role');
    await denied(db,claim,[orgA,joiningUser,'super_admin']);
  });
  // Model a matching historical privileged invitation, even one with a forged
  // invited_by pointing at a real owner. No attestation means no service grant.
  await asRole(db,null,async () => {
    await db.exec('reset role');
    const legacy = (await db.query(invite,[orgA,'joining@example.test','super_admin',identities.platformOwner.user])).rows[0];
    assert.equal(legacy.role_authorized_by,null);
    await switchRole(null,'service_role');
    await denied(db,claim,[orgA,joiningUser,'super_admin']);
    await denied(db,memberInsert,[orgA,joiningUser,'admin']);
  },{role:'service_role'});
});

test('B7 platform approval service path attests a hidden owner and allows owner invitation claim',async () => {
  await asRole(db,null,async () => {
    const row = (await db.query(invite,[orgB,'joining@example.test','super_admin',identities.platformOwner.user])).rows[0];
    assert.equal(row.role_authorized_by,identities.platformOwner.user);
    assert.equal((await db.query(claim,[orgB,joiningUser,'super_admin'])).rows[0].role,'super_admin');
    assert.deepEqual((await db.query('select * from organization_members where user_id=$1',[identities.platformOwner.user])).rows,[]);
    await denied(db,invite,[orgA,'forged@example.test','super_admin',identities.admin.user]);
  },{role:'service_role'});
});

test('B7 demoting an invitation issuer invalidates outstanding owner invitations',async () => {
  await asRole(db,identities.superAdmin,async () => {
    await db.query(invite,[orgA,'joining@example.test','super_admin',identities.superAdmin.user]);
    await switchRole(identities.platformOwner);
    await db.query("update organization_members set role='super_admin' where user_id=$1",[identities.admin.user]);
    await db.query("update organization_members set role='admin' where user_id=$1",[identities.superAdmin.user]);
    await switchRole(null,'service_role');
    await denied(db,claim,[orgA,joiningUser,'super_admin']);
  });
});

async function topic(organization) {
  await db.query("select set_config('realtime.topic',$1,true)",[`pods:${organization}`]);
}
const broadcast = "insert into realtime.messages(extension,event,payload) values('broadcast',$1,'{}') returning id";
const presence = "insert into realtime.messages(extension,event,payload) values('presence',null,'{}') returning id";

for (const [name,identity] of Object.entries(identities)) {
  test(`B1 ${name}: join/read, broadcast and presence follow tenant/role authority`,async () => {
    await asRole(db,identity,async () => {
      for (const tenant of [orgA,orgB]) {
        await topic(tenant);
        const member = identity.orgs.includes(tenant);
        const admin = member && name !== 'operator';
        assert.equal((await db.query('select * from realtime.messages')).rows.length,member ? 2 : 0);
        if (member) {
          await db.exec('savepoint presence_probe');
          assert.equal((await db.query(presence)).rows.length,1);
          await db.exec('rollback to presence_probe; release presence_probe');
        } else await denied(db,presence);
        for (const event of [null,'command','telemetry']) {
          if (admin) {
            await db.exec('savepoint broadcast_probe');
            assert.equal((await db.query(broadcast,[event])).rows.length,1);
            await db.exec('rollback to broadcast_probe; release broadcast_probe');
          } else await denied(db,broadcast,[event]);
        }
      }
    });
  });
}

const deviceClaims = {app_metadata:{is_device:true,organization_id:orgA,device_id:id(3,1)}};
test('B1 bound device JWT joins/receives and tracks presence but cannot broadcast command or telemetry',async () => {
  await asRole(db,{user:deviceUser},async () => {
    await topic(orgA);
    assert.equal((await db.query('select * from realtime.messages')).rows.length,2);
    assert.equal((await db.query(presence)).rows.length,1);
    for (const event of [null,'command','telemetry']) await denied(db,broadcast,[event]);
    await topic(orgB);
    assert.deepEqual((await db.query('select * from realtime.messages')).rows,[]);
    await denied(db,presence);
  },{claims:deviceClaims});
});

test('B1 device claim requires matching auth user, organization, device ID, and paired state',async () => {
  for (const [user,claims] of [
    [identities.ordinary.user,deviceClaims],
    [deviceUser,{app_metadata:{...deviceClaims.app_metadata,device_id:id(3,2)}}],
    [deviceUser,{app_metadata:{...deviceClaims.app_metadata,organization_id:orgB}}],
    [deviceUser,{user_metadata:deviceClaims.app_metadata}],
    [deviceUser,{app_metadata:{organization_id:orgA}}],
  ]) {
    await asRole(db,{user},async () => {
      await topic(orgA);
      assert.deepEqual((await db.query('select * from realtime.messages')).rows,[]);
      await denied(db,presence);
      await denied(db,broadcast,['command']);
    },{claims});
  }
  for (const invalidation of ['paired_at=null','device_token_hash=null','realtime_enabled=false','auth_user_id=null']) {
    await asRole(db,null,async () => {
      await db.query(`update pod_devices set ${invalidation} where id=$1`,[id(3,1)]);
      await switchRole({user:deviceUser},'authenticated',deviceClaims);
      await topic(orgA);
      assert.deepEqual((await db.query('select * from realtime.messages')).rows,[]);
      await denied(db,presence);
    },{role:'service_role'});
  }
});

test('B1 malformed/non-pods topics deny even platform owner without invalid-UUID exceptions',async () => {
  await asRole(db,identities.platformOwner,async () => {
    for (const malformed of ['pods:','pods:not-a-uuid',`other:${orgA}`,`pods:${orgA}:extra`]) {
      await db.query("select set_config('realtime.topic',$1,true)",[malformed]);
      assert.deepEqual((await db.query('select * from realtime.messages')).rows,[]);
      await denied(db,broadcast,['command']);
      await denied(db,presence);
    }
  });
});

test('B1 public callers and unsupported extensions have no realtime write authority',async () => {
  await asRole(db,null,async () => {
    await topic(orgA);
    assert.deepEqual((await db.query('select * from realtime.messages')).rows,[]);
    await denied(db,broadcast,['command']);
    await denied(db,presence);
  },{role:'anon'});
  await asRole(db,identities.admin,async () => {
    await topic(orgA);
    await denied(db,"insert into realtime.messages(extension,event,payload) values('unsupported','command','{}')");
  });
});
