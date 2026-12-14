"""Validate the public synthetic fixture locally. Network requires --playground."""
import argparse
import base64
import hashlib
import json
import subprocess
import zipfile
from pathlib import Path
from urllib.request import build_opener, HTTPRedirectHandler, Request

from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.serialization import pkcs12
from lxml import etree as xml


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def require(ok, message):
    if not ok:
        raise ValueError(message)


def pinned(path, digest):
    require(hashlib.sha256(path.read_bytes()).hexdigest() == digest, 'Unexpected file: ' + path.name)
    return path


def canonical(element):
    return xml.tostring(element, method='c14n', exclusive=True, with_comments=False)


def verify_response(root, soap, ds, wsu):
    """Pinned test signer only. Verify the exact Body that the caller will read."""
    from datetime import datetime, timezone
    from cryptography import x509

    def only(parent, tag):
        matches = parent.findall(tag)
        require(len(matches) == 1, 'Expected one ' + tag)
        return matches[0]

    def binary(node):
        return base64.b64decode(''.join(node.text.split()), validate=True)

    wsse = '{http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd}'
    require(root.tag == soap + 'Envelope' and not root.getroottree().docinfo.doctype, 'Invalid SOAP')
    body = only(root, soap + 'Body')
    require(len(body) == 1, 'Unexpected SOAP payload')
    security = only(only(root, soap + 'Header'), wsse + 'Security')
    token = only(security, wsse + 'BinarySecurityToken')
    signature = only(security, ds + 'Signature')
    info = only(signature, ds + 'SignedInfo')
    ref = only(info, ds + 'Reference')
    key_ref = only(only(only(signature, ds + 'KeyInfo'), wsse + 'SecurityTokenReference'), wsse + 'Reference')
    for target, link in ((body, ref), (token, key_ref)):
        ident = target.get(wsu + 'Id')
        require(ident and link.get('URI') == '#' + ident
                and sum(n.get(wsu + 'Id') == ident for n in root.iter()) == 1, 'Ambiguous signature target')
    exc = 'http://www.w3.org/2001/10/xml-exc-c14n#'
    for parent, tag, algorithm in (
        (info, 'CanonicalizationMethod', exc),
        (info, 'SignatureMethod', 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256'),
        (only(ref, ds + 'Transforms'), 'Transform', exc),
        (ref, 'DigestMethod', 'http://www.w3.org/2001/04/xmlenc#sha256')
    ):
        method = only(parent, ds + tag)
        require(method.get('Algorithm') == algorithm and len(method) == 0, 'Unsupported signing profile')
    signer = binary(token)
    require(hashlib.sha256(signer).hexdigest() ==
            'b810009edeaf22f6004fb5951e4a10a17ee71e41ab207f912c086ef4cafbf93b', 'Unknown Playground signer')
    cert = x509.load_der_x509_certificate(signer)
    require(cert.not_valid_before_utc <= datetime.now(timezone.utc) <= cert.not_valid_after_utc,
            'Expired or not yet valid signer')
    cert.public_key().verify(binary(only(signature, ds + 'SignatureValue')), canonical(info),
                             padding.PKCS1v15(), hashes.SHA256())
    require(hashlib.sha256(canonical(body)).digest() == binary(only(ref, ds + 'DigestValue')),
            'Invalid response digest')
    return body


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('schema', type=Path)
    parser.add_argument('--playground', action='store_true')
    parser.add_argument('--receipt', action='store_true', help='Request a synthetic Playground POK')
    args = parser.parse_args()
    if args.receipt and not args.playground:
        parser.error('--receipt requires --playground')
    pinned(args.archive, '711ca591e2e58e906212befab55ea72cbc5d960af49e444765b0428751002491')
    pinned(args.schema, '83597d08520cbfab7e51145df9a765d5ca22e2f9a38644a468d695657c7a032a')
    with zipfile.ZipFile(args.archive) as archive:
        key, cert, _ = pkcs12.load_key_and_certificates(
            archive.read('CA_EET-Playground-CZ00000019.p12'),
            archive.read('password_pokladni_cert_playground.txt').strip())
    private = key.private_bytes(ser.Encoding.DER, ser.PrivateFormat.PKCS8, ser.NoEncryption())
    fixture = dict(receipt=args.receipt, key=base64.b64encode(private).decode(),
                   cert=base64.b64encode(cert.public_bytes(ser.Encoding.DER)).decode())
    data = subprocess.run(['node', Path(__file__).with_name('eet-worker-test.mjs' if args.receipt else 'eet-playground.mjs')],
                          input=json.dumps(fixture).encode(), stdout=subprocess.PIPE, check=True).stdout
    root = xml.fromstring(data)
    ds = '{http://www.w3.org/2000/09/xmldsig#}'
    soap = '{http://schemas.xmlsoap.org/soap/envelope/}'
    v4 = '{http://fs.gov.cz/eet/schema/v4}'
    wsu = '{http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd}'
    body = root.find(soap + 'Body')
    sale = body.find(v4 + 'Trzba')
    xml.XMLSchema(xml.parse(str(args.schema))).assertValid(sale)
    header = sale.find(v4 + 'Hlavicka')
    fields = sale.find(v4 + 'Data')
    require(header.get('overeni') == ('false' if args.receipt else 'true') and fields.get('eic_popl') == 'CZ00000019'
            and fields.get('celk_trzba') == '123.45' and fields.get('id_pokl') == 'PD-TEST', 'Fixture only')
    info = root.find('.//' + ds + 'SignedInfo')
    ref = info.find(ds + 'Reference')
    require(ref.get('URI') == '#' + body.get(wsu + 'Id'), 'Reference mismatch')
    require(hashlib.sha256(canonical(body)).digest() ==
            base64.b64decode(ref.findtext(ds + 'DigestValue')), 'Invalid digest')
    cert.public_key().verify(base64.b64decode(root.findtext('.//' + ds + 'SignatureValue')),
                             canonical(info), padding.PKCS1v15(), hashes.SHA256())
    print('PASS XSD v4.1, exclusive C14N, SHA256, RSA signature, 123.45 CZK', flush=True)
    if not args.playground:
        return
    request = Request('https://pg.trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4', data=data,
                      headers={'Content-Type': 'text/xml; charset=utf-8',
                               'SOAPAction': '"http://fs.gov.cz/eet/OdeslaniTrzby"'})
    with build_opener(NoRedirect).open(request, timeout=20) as response:
        raw = response.read(65536)
        result = xml.fromstring(raw, xml.XMLParser(resolve_entities=False, no_network=True))
    # The code-0 diagnostic is a Chyba message and is unsigned by design.
    # It must never enter the receipt path, including on signature failure.
    if args.receipt:
        body = verify_response(result, soap, ds, wsu)
    else:
        require(result.tag == soap + 'Envelope' and len(result.findall(soap + 'Body')) == 1,
                'Unexpected diagnostic envelope')
        body = result.find(soap + 'Body')
        require(len(body) == 1, 'Unexpected diagnostic payload')
    reply = body.find(v4 + 'Odpoved')
    require(reply is not None, 'No EET response')
    xml.XMLSchema(xml.parse(str(args.schema))).assertValid(reply)
    require(reply.find(v4 + 'Hlavicka').get('uuid_zpravy') == header.get('uuid_zpravy'), 'Wrong UUID')
    if args.receipt:
        print('PASS signed response and matching UUID')
        confirmation = reply.find(v4 + 'Potvrzeni')
        require(confirmation is not None and confirmation.get('test') in ('true','1')
                and confirmation.get('pok', '').lower().endswith('-ff'), 'Invalid Playground POK')
        subprocess.run(['node', Path(__file__).with_name('eet-worker-test.mjs')],
                       input=json.dumps(dict(xml=raw.decode(), uuid=header.get('uuid_zpravy'))).encode(), check=True)
        print('Playground test POK received')
        return
    error = reply.find(v4 + 'Chyba')
    require(error is not None and error.get('kod') == '0', 'Unexpected verification result')
    print('Warning codes', [w.get('kod_varov') for w in reply.findall(v4 + 'Varovani')])
    print('Playground returned code 0. Diagnostic only, no trusted receipt.')


if __name__ == '__main__':
    main()
