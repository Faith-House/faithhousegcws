import test from 'node:test';
import assert from 'node:assert/strict';
import {isJarvisReturnCommand,jarvisReturnUrl} from '../public/atlas-navigation.js';
test('Atlas returns to the Jarvis dashboard with the selected profile and room',()=>{
  const url=new URL(jarvisReturnUrl({profileId:'cooper',room:'living-room'}),'http://127.0.0.1:3210');assert.equal(url.pathname,'/dashboard');assert.equal(url.searchParams.get('profileId'),'cooper');assert.equal(url.searchParams.get('room'),'living-room');
  assert.equal(new URL(jarvisReturnUrl(),'http://localhost').searchParams.get('profileId'),null);
});
test('Returning to Jarvis uses the same direct path for voice and typed wording without swallowing explanations or negations',()=>{
  for(const q of ['Jarvis, go back to Jarvis','Hey Jarvis, switch back to Jarvis.','Atlas, return me to Jarvis','Close Atlas','back to Jarvis','Go back','Open Jarvis dashboard'])assert.ok(isJarvisReturnCommand(q),q);
  for(const q of ['Do not go back to Jarvis','How do I return to Jarvis?','Analyze this property','Give me my real estate briefing'])assert.equal(isJarvisReturnCommand(q),false,q);
});
