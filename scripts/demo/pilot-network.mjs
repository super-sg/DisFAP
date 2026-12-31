import { isIPv4 } from 'node:net';

// This public-IP demo has exactly one broker. Stale /32s also grant access.
export function brokerAllowed(group, ip) {
  if (!isIPv4(ip)) throw Error('Cannot verify current public IP');
  let allowed = false;
  for (const rule of group.IpPermissions) {
    const tcp = rule.IpProtocol === 'tcp' || rule.IpProtocol === '6';
    if (rule.IpProtocol !== '-1' && !(tcp && rule.FromPort <= 3389 && rule.ToPort >= 3389)) continue;
    if (
      !tcp || rule.FromPort !== 3389 || rule.ToPort !== 3389 ||
      rule.Ipv6Ranges?.length || rule.UserIdGroupPairs?.length || rule.PrefixListIds?.length ||
      !rule.IpRanges?.length || rule.IpRanges.some((range) => range.CidrIp !== ip + '/32')
    ) throw Error('Review RDP ingress. The pilot accepts only TCP 3389 from the current broker IPv4 /32.');
    allowed = true;
  }
  return allowed;
}
