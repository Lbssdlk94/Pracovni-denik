// Wait for the previous dialog to finish closing before showing its replacement.
// Otherwise its queued close handlers can dispose the newly opened form.
export function closeDialog(modal){
 if(!modal.open)return Promise.resolve();
 return new Promise(resolve=>{modal.addEventListener('close',resolve,{once:true});modal.close();});
}

// Move the existing buttons, never clone them: listeners and unsaved-form guards survive.
export function dialogHeaderActions(header,close,bellMarkup=''){
 if(!header||!close)return;
 let actions=header.querySelector(':scope > .dialog-header-actions');
 if(!actions){actions=document.createElement('div');actions.className='dialog-header-actions';header.append(actions);}
 header.classList.add('has-dialog-header-actions');
 if(close.parentElement!==actions)actions.append(close);
 const bells=[...header.querySelectorAll('[data-notifications-open]')];
 let bell=bells.shift();for(const duplicate of bells)duplicate.remove();
 if(!bell&&bellMarkup){actions.insertAdjacentHTML('afterbegin',bellMarkup);bell=actions.querySelector('[data-notifications-open]');}
 if(bell&&bell.parentElement!==actions)actions.prepend(bell);
 if(bell&&actions.firstElementChild!==bell)actions.prepend(bell);
 for(const legacy of header.querySelectorAll('.notification-dialog-bell'))if(!legacy.children.length)legacy.remove();
 return actions;
}
