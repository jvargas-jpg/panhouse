export function openMessenger(projectId?:string){window.dispatchEvent(new CustomEvent('panhouse:open-chat',{detail:{projectId}}));}
