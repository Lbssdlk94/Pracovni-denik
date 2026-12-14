"""Validate EET credentials locally. Write a scoped Worker secret only with --install."""
import argparse
import base64
import getpass
import json
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def cn(name):
    return name.get_attributes_for_oid(x509.NameOID.COMMON_NAME)[0].value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('p12', type=Path)
    parser.add_argument('trusted_signer', type=Path, help='Independently authenticated GFŘ production certificate, DER or PEM')
    parser.add_argument('--discipline', choices=['garden', 'irrigation'], required=True)
    parser.add_argument('--installation', required=True)
    parser.add_argument('--register', required=True)
    parser.add_argument('--unit', required=True)
    parser.add_argument('--from-date', required=True, help='ISO 8601 including timezone')
    parser.add_argument('--install', metavar='WORKER_NAME')
    parser.add_argument('--enable', action='store_true')
    parser.add_argument('--auto', action='store_true')
    args = parser.parse_args()
    require(re.fullmatch(r'[a-zA-Z0-9_-]{1,20}', args.register), 'Invalid register')
    require(re.fullmatch(r'[1-9][0-9]{0,8}', args.unit), 'Invalid unit')
    require(not args.auto or args.enable, '--auto requires --enable')
    start = datetime.fromisoformat(args.from_date)
    require(start.tzinfo and start >= datetime(2026, 12, 31, 23, tzinfo=timezone.utc), 'Invalid activation date')
    signer_bytes = args.trusted_signer.read_bytes()
    signer = (x509.load_pem_x509_certificate if signer_bytes.startswith(b'-----') else
              x509.load_der_x509_certificate)(signer_bytes)
    require(cn(signer.subject) == 'Spolecne technicke zarizeni spravce dane EET'
            and cn(signer.issuer) == 'I.CA Public CA/RSA 06/2022', 'Unexpected GFŘ signer')
    password = getpass.getpass('PKCS#12 password: ').encode()
    key, cert, _ = pkcs12.load_key_and_certificates(args.p12.read_bytes(), password)
    require(isinstance(key, rsa.RSAPrivateKey) and key.key_size >= 2048 and cert is not None
            and key.public_key().public_numbers() == cert.public_key().public_numbers(), 'Invalid RSA pair')
    eic = cn(cert.subject)
    require(re.fullmatch(r'CZ[0-9]{8,10}', eic) and re.fullmatch(r'EETv2 NCA SubCA RSA [0-9]{2}/[0-9]{4}',cn(cert.issuer)),
            'Unexpected production certificate')
    now = datetime.now(timezone.utc)
    for c in (cert, signer):
        require(c.not_valid_before_utc <= now < c.not_valid_after_utc and start < c.not_valid_after_utc,
                'Certificate outside validity period')
    print('Local checks passed. Earliest expiry:', min(cert.not_valid_after_utc, signer.not_valid_after_utc))
    if not args.install:
        return
    require(re.fullmatch('[a-z0-9][a-z0-9-]{0,62}', args.install), 'Invalid Worker name')
    bundle = dict(installation=args.installation, discipline=args.discipline, eic=eic,
                  register=args.register, unit=args.unit, enabled=args.enable, auto=args.auto,
                  pin=signer.fingerprint(hashes.SHA256()).hex(),
                  signerExpires=int(signer.not_valid_after_utc.timestamp()*1000),
                  cert=base64.b64encode(cert.public_bytes(ser.Encoding.DER)).decode(),
                  key=base64.b64encode(key.private_bytes(ser.Encoding.DER, ser.PrivateFormat.PKCS8,
                                                         ser.NoEncryption())).decode())
    bundle['from'] = start.isoformat()
    subprocess.run(['wrangler', 'secret', 'put', 'EET_'+args.discipline.upper(), '--name', args.install],
                   input=json.dumps(bundle).encode(), check=True)


if __name__ == '__main__':
    main()
