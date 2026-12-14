import {AsnParser,AsnSerializer} from '@peculiar/asn1-schema';
import {Certificate} from '@peculiar/asn1-x509';
import {DOMParser} from '@xmldom/xmldom';
import {ExclusiveCanonicalization} from 'xml-crypto/lib/exclusive-canonicalization.js';

const bytes=s=>new TextEncoder().encode(s);
const unpack=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
const pack=a=>btoa(String.fromCharCode(...new Uint8Array(a)));
const rsa={name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'};
const hash=a=>crypto.subtle.digest('SHA-256',a);
const pin=async a=>Array.from(new Uint8Array(await hash(a)),x=>x.toString(16).padStart(2,'0')).join('');
function ensure(ok){if(!ok)throw Error('EET_INVALID');}
const testSigner='b810009edeaf22f6004fb5951e4a10a17ee71e41ab207f912c086ef4cafbf93b';
const testCert='7ec806e61e00a9d9851cb9073dbba66da0ae0604a62d62cd02a93c8edc061c05';
const soap='http://schemas.xmlsoap.org/soap/envelope/',v4='http://fs.gov.cz/eet/schema/v4';
const oasis='http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-';
const wsu=oasis+'wssecurity-utility-1.0.xsd',wsse=oasis+'wssecurity-secext-1.0.xsd';
const token=oasis+'x509-token-profile-1.0#X509v3',encoding=oasis+'soap-message-security-1.0#Base64Binary';
const ds='http://www.w3.org/2000/09/xmldsig#',exc='http://www.w3.org/2001/10/xml-exc-c14n#';
async function certificate(der){
 const c=AsnParser.parse(der,Certificate).tbsCertificate;
 const name=(subject)=>subject.flat().find(v=>v.type==='2.5.4.3')?.value.toString();
 const expires=+c.validity.notAfter.getTime();
 ensure(+c.validity.notBefore.getTime()<=Date.now()&&expires>Date.now());
 const pub=await crypto.subtle.importKey('spki',AsnSerializer.serialize(c.subjectPublicKeyInfo),rsa,false,['verify']);
 return {pub,cn:name(c.subject),issuer:name(c.issuer),expires};
}
export async function credentials(config,test=false){
 const der=unpack(config.cert),fingerprint=await pin(der);
 const {pub,cn,issuer,expires}=await certificate(der);
 ensure(cn===config.eic&&/^CZ\d{8,10}$/.test(cn));
 ensure(test?fingerprint===testCert:fingerprint!==testCert&&/^EETv2 NCA SubCA RSA [0-9]{2}\/[0-9]{4}$/.test(issuer)&&config.pin!==testSigner&&Number.isSafeInteger(config.signerExpires)&&config.signerExpires>Date.now());
 ensure(/^[a-f0-9]{64}$/.test(config.pin)&&(!test||config.pin===testSigner));
 ensure(/^[1-9]\d{0,8}$/.test(config.unit)&&/^[A-Za-z0-9_-]{1,20}$/.test(config.register));
 const signingKey=await crypto.subtle.importKey('pkcs8',unpack(config.key),rsa,false,['sign']);
 const challenge=crypto.getRandomValues(new Uint8Array(32));
 ensure(await crypto.subtle.verify(rsa,pub,await crypto.subtle.sign(rsa,signingKey,challenge),challenge));
 return {signingKey,expires:test?expires:Math.min(expires,config.signerExpires),der};
}

export async function envelope(config,row,test=false){
 const {signingKey,der}=await credentials(config,test);
 const id=row.uuid,serial='PD-'+row.seq,now=new Date(),dat_trzby=row.occurred;
 ensure(/^[a-f0-9-]{36}$/.test(id)&&Number.isSafeInteger(row.seq)&&row.seq>0);
 ensure(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(dat_trzby)&&Date.parse(dat_trzby)<=Date.now());
 ensure(Number.isSafeInteger(row.amount)&&row.amount!==0&&Math.abs(row.amount)<=9999999999);
 const celk_trzba=(row.amount/100).toFixed(2);
const body=`<soapenv:Body xmlns:soapenv="${soap}" xmlns:wsu="${wsu}" wsu:Id="body-${id}"><v4:Trzba xmlns:v4="${v4}"><v4:Hlavicka dat_odesl="${now.toISOString().slice(0,19)}Z" overeni="false" prvni_zaslani="${row.attempts===1}" uuid_zpravy="${id}"></v4:Hlavicka><v4:Data celk_trzba="${celk_trzba}" dat_trzby="${dat_trzby}" eic_popl="${config.eic}" id_jednotky="${config.unit}" id_pokl="${config.register}" porad_cis="${serial}"></v4:Data></v4:Trzba></soapenv:Body>`;
 const digest=pack(await hash(bytes(body)));
const info=`<ds:SignedInfo xmlns:ds="${ds}"><ds:CanonicalizationMethod Algorithm="${exc}"></ds:CanonicalizationMethod><ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"></ds:SignatureMethod><ds:Reference URI="#body-${id}"><ds:Transforms><ds:Transform Algorithm="${exc}"></ds:Transform></ds:Transforms><ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod><ds:DigestValue>${digest}</ds:DigestValue></ds:Reference></ds:SignedInfo>`;
 const signature=pack(await crypto.subtle.sign(rsa,signingKey,bytes(info)));
const security=`<wsse:Security xmlns:wsse="${wsse}" xmlns:wsu="${wsu}"><wsse:BinarySecurityToken EncodingType="${encoding}" ValueType="${token}" wsu:Id="cert-${id}">${pack(der)}</wsse:BinarySecurityToken><ds:Signature xmlns:ds="${ds}">${info}<ds:SignatureValue>${signature}</ds:SignatureValue><ds:KeyInfo><wsse:SecurityTokenReference><wsse:Reference URI="#cert-${id}" ValueType="${token}"/></wsse:SecurityTokenReference></ds:KeyInfo></ds:Signature></wsse:Security>`;
return (`<soapenv:Envelope xmlns:soapenv="${soap}"><soapenv:Header>${security}</soapenv:Header>${body}</soapenv:Envelope>`);
}
function one(parent,ns,name){
 const matches=Array.from(parent.childNodes).filter(n=>n.namespaceURI===ns&&n.localName===name);
 ensure(matches.length===1);return matches[0];
}
function canonical(node){return bytes(new ExclusiveCanonicalization().process(node));}
export async function verifyReceipt(xml,uuid,expectedPin,test=false){
 ensure(xml.length<=65536&&!/<!DOCTYPE|<!ENTITY/i.test(xml));
 const doc=new DOMParser({onError(){throw Error('EET_XML');}}).parseFromString(xml,'application/xml');
 const root=doc.documentElement;
 ensure(root.localName==='Envelope'&&root.namespaceURI===soap);
 const body=one(root,soap,'Body'),reply=one(body,v4,'Odpoved');
 ensure(one(reply,v4,'Hlavicka').getAttribute('uuid_zpravy')===uuid);
 if(reply.getElementsByTagNameNS(v4,'Chyba').length){
  const code=one(reply,v4,'Chyba').getAttribute('kod');
  ensure(/^\d{1,3}$/.test(code));return {error:code};
 }
 const security=one(one(root,soap,'Header'),wsse,'Security');
 const cert=one(security,wsse,'BinarySecurityToken'),signature=one(security,ds,'Signature');
 const info=one(signature,ds,'SignedInfo'),ref=one(info,ds,'Reference');
 const keyRef=one(one(one(signature,ds,'KeyInfo'),wsse,'SecurityTokenReference'),wsse,'Reference');
 for(const [target,link] of [[body,ref],[cert,keyRef]]){
  const id=target.getAttributeNS(wsu,'Id');
  ensure(id&&link.getAttribute('URI')==='#'+id&&Array.from(doc.getElementsByTagName('*')).filter(n=>n.getAttributeNS(wsu,'Id')===id).length===1);
 }
 for(const [parent,name,algorithm] of [[info,'CanonicalizationMethod',exc],[info,'SignatureMethod','http://www.w3.org/2001/04/xmldsig-more#rsa-sha256'],[one(ref,ds,'Transforms'),'Transform',exc],[ref,'DigestMethod','http://www.w3.org/2001/04/xmlenc#sha256']]){
  const method=one(parent,ds,name);
  ensure(method.getAttribute('Algorithm')===algorithm&&!method.getElementsByTagName('*').length);
 }
 const der=unpack(cert.textContent);
 ensure(await pin(der)===expectedPin&&(test?expectedPin===testSigner:expectedPin!==testSigner));
 const {pub,cn}=await certificate(der);
 ensure(cn===(test?'NEOSTRE - playground prostredi EET':'Spolecne technicke zarizeni spravce dane EET'));
 ensure(await crypto.subtle.verify(rsa,pub,unpack(one(signature,ds,'SignatureValue').textContent),canonical(info)));
 ensure(pack(await hash(canonical(body)))===one(ref,ds,'DigestValue').textContent.trim());
 const result=one(reply,v4,'Potvrzeni'),pok=result.getAttribute('pok');
 ensure(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}-[a-f0-9]{2}$/i.test(pok));
 ensure(test?['1','true'].includes(result.getAttribute('test'))&&/-ff$/i.test(pok):!result.hasAttribute('test')&&!/-ff$/i.test(pok));
 const warnings=Array.from(reply.getElementsByTagNameNS(v4,'Varovani'),w=>w.getAttribute('kod_varov'));
 ensure(warnings.every(w=>/^\d{1,3}$/.test(w)));
 return {pok,notice:warnings.join(',')||null};
}
export async function transmit(config,row,test=false){
 const body=await envelope(config,row,test);
 const response=await fetch(test?'https://pg.trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4':'https://trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4',{
  method:'POST',redirect:'error',headers:{'Content-Type':'text/xml; charset=utf-8',SOAPAction:'"http://fs.gov.cz/eet/OdeslaniTrzby"'},body,signal:AbortSignal.timeout(15000)
 });
 if(!response.ok)throw Error('EET_HTTP');
 return verifyReceipt(await response.text(),row.uuid,config.pin,test);
}
