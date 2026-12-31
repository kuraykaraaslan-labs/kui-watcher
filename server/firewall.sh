#!/bin/bash
# kui-watcher-firewall up|down|show: the rules for the two Linux users that open the addresses of strangers. The program checks
# the same; these hold if it has a mistake. They are a table of their own, and no other rule of the machine is touched.
set -euo pipefail
export PATH=$PATH:/usr/sbin:/sbin
USER_ID=${USER_ID:-$(id -u kui-watcher-fetch)} BROWSER_ID=${BROWSER_ID:-$(id -u kui-watcher-browser)} PROXY_PORT=3599 RESOLVERS=${RESOLVERS:-/etc/resolv.conf}
TARGETS=${TARGETS-$(. /etc/kui-watcher/fetcher.env; printf %s "${FETCHER_ALLOWED_TARGETS:-}")}

rules() {
  local address port target
  echo 'table inet kui_watcher'
  echo 'delete table inet kui_watcher'
  [ "$1" = up ] || return 0
  echo 'table inet kui_watcher {
  chain output {
    type filter hook output priority filter; policy accept;
    meta skuid { '"$USER_ID, $BROWSER_ID"' } jump fetcher
  }
  chain fetcher {
    ct state established accept'
  # The browser reaches the outside only through the proxy beside it.
  echo "    meta skuid $BROWSER_ID ip daddr 127.0.0.1 tcp dport $PROXY_PORT accept"
  # Names: only the resolvers of this machine, only their port.
  while read -r address; do
    [[ $address == *:* ]] && echo "    ip6 daddr ${address%%%*} meta l4proto { tcp, udp } th dport 53 accept" || echo "    ip daddr $address meta l4proto { tcp, udp } th dport 53 accept"
  done < <(awk '$1 == "nameserver" { print $2 }' "$RESOLVERS" | sort -u)
  # What the owner named in fetcher.env.
  for target in ${TARGETS//,/ }; do
    port=${target##*:} address=${target%:*}
    [[ $address == \[* ]] && echo "    ip6 daddr ${address//[\[\]]/} tcp dport $port accept" || echo "    ip daddr $address tcp dport $port accept"
  done
  echo '    oifname "lo" reject
    fib daddr type { local, broadcast, multicast } reject
    ip daddr { 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.0.0.0/24, 192.168.0.0/16, 198.18.0.0/15, 224.0.0.0/3 } reject
    ip6 daddr { ::/96, ::ffff:0:0/96, 64:ff9b::/96, fc00::/7, fe80::/10, ff00::/8 } reject
    meta l4proto tcp accept
    reject
  }
}'
}
case ${1:-} in
  up | down) rules "$1" | nft -f - ;;
  show) rules up ;;
  *) sed -n 2,3p "$0"; exit 1 ;;
esac
