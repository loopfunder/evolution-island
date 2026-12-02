// Optional developer capture of the actual collection history page.
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const require=createRequire(import.meta.url);
const url=new URL(process.argv[2] || 'http://127.0.0.1:8080/');
url.searchParams.set('replay','1');url.hash='guide';
const destination=resolve(process.argv[3] || 'shots');
await mkdir(destination,{recursive:true});
const temp=await mkdtemp(join(destination,'.render-'));
let browser;
try {
  const {chromium}=require(process.env.REPLAY_PLAYWRIGHT || 'playwright-core');
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'});
  await page.goto(url.href,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#history-scrub')?.hasAttribute('max'));
  const scrub=page.locator('#history-scrub');
  const steps=Number(await scrub.getAttribute('max')), frames=Math.min(160,steps);
  for(let n=0;n<=frames;n++){
    const position=frames ? Math.round(n*steps/frames) : 0;
    await scrub.evaluate((el,value)=>{el.value=value;el.dispatchEvent(new Event('input'));},position);
    await page.locator('#station').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
    await page.evaluate(()=>Promise.all(Array.from(document.querySelectorAll('#cards img'),im=>im.decode())));
    await page.screenshot({path:join(temp,'frame-'+String(n).padStart(3,'0')+'.jpg'),type:'jpeg',quality:90});
  }
  await promisify(execFile)('ffmpeg',['-loglevel','error','-framerate','4','-i',join(temp,'frame-%03d.jpg'),
    '-vf','tpad=start_mode=clone:start_duration=0.5:stop_mode=clone:stop_duration=1',
    '-c:v','libvpx-vp9','-pix_fmt','yuv420p','-threads','2',join(temp,'replay.webm')]);
  await rename(join(temp,'frame-'+String(frames).padStart(3,'0')+'.jpg'),join(destination,'replay.jpg'));
  await rename(join(temp,'replay.webm'),join(destination,'replay.webm'));
} finally {
  if(browser)await browser.close();
  await rm(temp,{recursive:true,force:true});
}
