import assert from 'node:assert/strict';
import { brokerAllowed } from './demo/pilot-network.mjs';

const ip = '192.0.2.1';
const rule = { IpProtocol: 'tcp', FromPort: 3389, ToPort: 3389, IpRanges: [{ CidrIp: ip + '/32' }] };
const check = (...IpPermissions) => brokerAllowed({ IpPermissions }, ip);
assert.equal(check(), false);
assert.equal(check(rule), true);
assert.equal(check({ ...rule, FromPort: 443, ToPort: 443 }), false);
for (const other of [
  { IpProtocol: '-1' }, { ...rule, FromPort: 1 }, { ...rule, IpRanges: [{ CidrIp: '0.0.0.0/0' }] },
  { ...rule, Ipv6Ranges: [{ CidrIpv6: '::/0' }] }, { ...rule, IpRanges: [{ CidrIp: '192.0.2.2/32' }] },
  { ...rule, UserIdGroupPairs: [{}] }, { ...rule, PrefixListIds: [{}] },
]) assert.throws(() => check(rule, other), /Review RDP/);
