'use strict';
const message = document.getElementById('message');
async function post(path, payload) {
  const response = await fetch(path, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)});
  if (!response.ok) throw new Error('Access denied');
  return response.json();
}
async function signIn(register) {
  const code = register ? document.getElementById('code').value.trim() : '';
  if (register && !code) {
    message.textContent='Enter your one-time setup code first.';
    return;
  }
  if (!window.PublicKeyCredential?.parseRequestOptionsFromJSON || !PublicKeyCredential.parseCreationOptionsFromJSON) {
    message.textContent='Use a current version of Safari, Chrome or Firefox with passkeys enabled.';
    return;
  }
  message.textContent='Follow the sign-in prompt on your device.';
  try {
    const {options,ticket}=await post('/options',{code});
    const credential = register
      ? await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)})
      : await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)});
    await post('/verify',{code,ticket,credential:credential.toJSON()});
    location.replace('/');
  } catch (err) {
    message.textContent=register ? 'Setup did not complete. Check the code and try again.' : 'Sign-in did not complete. Try again with your registered passkey.';
  }
}
document.getElementById('login').onclick=()=>signIn(false);
document.getElementById('register').onclick=()=>signIn(true);
