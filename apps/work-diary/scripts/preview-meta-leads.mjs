import {stat,readFile} from 'node:fs/promises';
import {previewMetaLeads,metaLeadPreviewSummary} from '../worker/meta-leads-preview.js';

const MAX_FILE_BYTES=2_000_000;
try{
 const file=process.argv[2];
 if(process.argv.length!==3||!file||file.startsWith('-'))throw Error('usage');
 const info=await stat(file);if(!info.isFile()||info.size>MAX_FILE_BYTES)throw Error('file_limit');
 const bytes=await readFile(file);if(bytes.length>MAX_FILE_BYTES)throw Error('file_limit');
 const input=JSON.parse(bytes.toString('utf8'));
 const preview=await previewMetaLeads(input);
 // No personal data or raw identity hashes on standard output.
 console.log(JSON.stringify(metaLeadPreviewSummary(preview),null,2));
}catch(error){
 // Do not print parser exception snippets, input paths, credentials or contents.
 const code=error.code&&/^[a-z_]+$/.test(error.code)?error.code:'invalid_input_or_file';
 console.error('Meta dry-run: '+code+'. Use one synthetic JSON fixture (up to 2 MB).');
 process.exitCode=1;
}
