#!/usr/bin/env bash
# Lo corre el dueño del repositorio, UNA vez, dentro del servidor y en la carpeta del proyecto.
#   bash scripts/subir-secretos.sh ssh IP_O_DOMINIO [ruta-del-.env]
#   bash scripts/subir-secretos.sh easypanel
# Sube los secretos a GitHub con gh. Nunca muestra sus valores.
set -euo pipefail
umask 077

error() { echo "Error: $*" >&2; exit 1; }
modo=${1:-}
case "$modo" in ssh|easypanel) ;; *) error "indica ssh o easypanel (ver docs/CI_CD.md)";; esac

command -v gh >/dev/null || error "instala gh: https://cli.github.com"
gh auth status >/dev/null 2>&1 || error "primero corre: gh auth login"
repo=${REPO:-vikingux/ayudaecuador-online}
[ "$(gh api "repos/$repo" --jq .permissions.admin)" = true ] || error "tu cuenta de gh no es dueña de $repo"

if [ "$modo" = ssh ]; then
  host=${2:-}
  archivo=${3:-.env}
  [ -n "$host" ] || error "falta la IP o el dominio del servidor"
  [ -f "$archivo" ] || error "no encuentro $archivo"
  for nombre in CURATOR_TOKENS SESSION_SECRET; do
    grep -Eq "^$nombre=[\"']?[^\"' #]" "$archivo" || error "$nombre está vacío en $archivo"
  done
  if ! grep -Eq "^LOPDP_HMAC_KEY=[\"']?[^\"' #]" "$archivo"; then
    echo "OJO: falta LOPDP_HMAC_KEY en $archivo. Los pedidos de ayuda, los teléfonos y las fotos se guardarán SIN cifrar." >&2
    echo "Para crearla: openssl rand -hex 32. Guarda una copia fuera del servidor: sin ella no se podrán leer." >&2
    read -rp "¿Seguir sin cifrado? Escribe SI: " respuesta
    [ "$respuesta" = SI ] || error "agrega LOPDP_HMAC_KEY y vuelve a correr este script"
  fi
  puerto=${SSH_PORT:-22}
  destino=$(cd "$(dirname "$archivo")" && pwd)
fi

# Los secretos quedan en el entorno «produccion», que solo puede usar la rama main.
gh api -X PUT "repos/$repo/environments/produccion" --input - >/dev/null <<'JSON'
{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}
JSON
politicas="repos/$repo/environments/produccion/deployment-branch-policies"
if ! grep -qx main <<< "$(gh api "$politicas" --jq '.branch_policies[].name')"; then
  gh api -X POST "$politicas" -f name=main >/dev/null
fi

subir() { gh secret set "$1" --repo "$repo" --env produccion >/dev/null; echo "Subido: $1"; }

if [ "$modo" = easypanel ]; then
  read -rsp "Pega la URL de despliegue de Easypanel (no se verá): " url; echo
  [[ "$url" == http?(s)://* ]] || error "eso no parece una URL"
  printf '%s' "$url" | subir EASYPANEL_WEBHOOK
else
  docker compose version >/dev/null 2>&1 || error "este usuario no puede usar docker compose"
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  marca=ayudaecuador-github-actions
  ssh-keygen -q -t ed25519 -N '' -C "$marca" -f "$tmp/key"
  prefijo=$host; [ "$puerto" = 22 ] || prefijo="[$host]:$puerto"
  for k in /etc/ssh/ssh_host_*_key.pub; do awk -v h="$prefijo" '{print h, $1, $2}' "$k"; done > "$tmp/known"
  [ -s "$tmp/known" ] || error "no pude leer la identidad SSH del servidor"

  subir ENV_PRODUCCION < "$archivo"
  subir SSH_KEY < "$tmp/key"
  subir SSH_KNOWN_HOSTS < "$tmp/known"
  printf '%s' "$host" | subir SSH_HOST
  printf '%s' "$puerto" | subir SSH_PORT
  id -un | tr -d '\n' | subir SSH_USER
  printf '%s' "$destino" | subir DEPLOY_PATH

  # Una sola llave de despliegue: la nueva reemplaza a la anterior.
  mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys
  { grep -v " $marca\$" ~/.ssh/authorized_keys || true; echo "restrict $(cat "$tmp/key.pub")"; } > "$tmp/auth"
  cat "$tmp/auth" > ~/.ssh/authorized_keys
fi

echo
echo "Todo subido, pero el despliegue sigue APAGADO. Para encenderlo:"
echo "  gh variable set DEPLOY_MODE --repo $repo --body $modo"
