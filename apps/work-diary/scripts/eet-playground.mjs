// No production transport. Only the pinned, publicly distributed demo certificate
// and a synthetic split payment are used. The signing key arrives on stdin.
import {eetDrafts} from '../worker/eet-draft.js';
import {readFileSync} from 'node:fs';
import {X509Certificate,createHash} from 'node:crypto';

const {key,cert,receipt=false}=JSON.parse(readFileSync(0,'utf8'));
const der=Buffer.from(cert,'base64');
if(createHash('sha256').update(der).digest('hex')!=='7ec806e61e00a9d9851cb9073dbba66da0ae0604a62d62cd02a93c8edc061c05')throw Error('Unexpected demo certificate');
const algorithm={name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'};
const signingKey=await crypto.subtle.importKey('pkcs8',Buffer.from(key,'base64'),algorithm,false,['sign']);
const now=new Date(),paidAt=Math.floor(now.getTime()/1000)*1000-30000;
const [date,paymentTime]=new Date(paidAt).toLocaleString('sv-SE',{timeZone:'Europe/Prague'}).split(' ');
const [draft]=eetDrafts(['cash','card'].map((method,i)=>({
 operation_id:'demo',id:'part'+i,job_id:'fixture',discipline:'garden',kind:'money',status:'paid',
 data:JSON.stringify({jobPayment:true,direction:'income',method,contactMode:'onsite',date,paymentTime,paidAt,amountMinor:[10000,2345][i]})
})));
if(!draft.candidate)throw Error(draft.issues.join(','));
const {dat_trzby,celk_trzba}=draft.candidate;
const id=crypto.randomUUID(),serial='TEST-'+id.slice(0,18);
const soap='http://schemas.xmlsoap.org/soap/envelope/',v4='http://fs.gov.cz/eet/schema/v4';
const oasis='http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-';
const wsu=oasis+'wssecurity-utility-1.0.xsd',wsse=oasis+'wssecurity-secext-1.0.xsd';
const token=oasis+'x509-token-profile-1.0#X509v3',encoding=oasis+'soap-message-security-1.0#Base64Binary';
const ds='http://www.w3.org/2000/09/xmldsig#',exc='http://www.w3.org/2001/10/xml-exc-c14n#';
// Fixed XML vocabulary, sorted attributes, no free-form input. Both signed
// fragments are serialized directly in exclusive canonical form.
const body=`<soapenv:Body xmlns:soapenv="${soap}" xmlns:wsu="${wsu}" wsu:Id="body-${id}"><v4:Trzba xmlns:v4="${v4}"><v4:Hlavicka dat_odesl="${now.toISOString().slice(0,19)}Z" overeni="${receipt===true?"false":"true"}" prvni_zaslani="true" uuid_zpravy="${id}"></v4:Hlavicka><v4:Data celk_trzba="${celk_trzba}" dat_trzby="${dat_trzby}" eic_popl="CZ00000019" id_jednotky="303" id_pokl="PD-TEST" porad_cis="${serial}"></v4:Data></v4:Trzba></soapenv:Body>`;
const digest=Buffer.from(await crypto.subtle.digest('SHA-256',Buffer.from(body))).toString('base64');
const info=`<ds:SignedInfo xmlns:ds="${ds}"><ds:CanonicalizationMethod Algorithm="${exc}"></ds:CanonicalizationMethod><ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"></ds:SignatureMethod><ds:Reference URI="#body-${id}"><ds:Transforms><ds:Transform Algorithm="${exc}"></ds:Transform></ds:Transforms><ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod><ds:DigestValue>${digest}</ds:DigestValue></ds:Reference></ds:SignedInfo>`;
const signature=Buffer.from(await crypto.subtle.sign(algorithm,signingKey,Buffer.from(info)));
const pub=await crypto.subtle.importKey('spki',new X509Certificate(der).publicKey.export({format:'der',type:'spki'}),algorithm,false,['verify']);
if(!await crypto.subtle.verify(algorithm,pub,signature,Buffer.from(info)))throw Error('Demo key mismatch');
const security=`<wsse:Security xmlns:wsse="${wsse}" xmlns:wsu="${wsu}"><wsse:BinarySecurityToken EncodingType="${encoding}" ValueType="${token}" wsu:Id="cert-${id}">${der.toString('base64')}</wsse:BinarySecurityToken><ds:Signature xmlns:ds="${ds}">${info}<ds:SignatureValue>${signature.toString('base64')}</ds:SignatureValue><ds:KeyInfo><wsse:SecurityTokenReference><wsse:Reference URI="#cert-${id}" ValueType="${token}"/></wsse:SecurityTokenReference></ds:KeyInfo></ds:Signature></wsse:Security>`;
process.stdout.write(`<soapenv:Envelope xmlns:soapenv="${soap}"><soapenv:Header>${security}</soapenv:Header>${body}</soapenv:Envelope>`);
