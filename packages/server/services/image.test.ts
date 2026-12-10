import { test, expect } from 'bun:test';
import sharp from 'sharp';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../database/database';
import { createImageService } from './image.service';

test('validates image decoding, isolates access, removes metadata and cleans expired files', async () => {
 const directory = await mkdtemp(join(tmpdir(), 'kaoyan-images-'));
 const db = openDatabase(':memory:');let time = Date.now();
 try {
  for(const user of ['a','b'])db.query('INSERT INTO users VALUES (?, ?, ?, ?)').run(user,user,'test',0);
  const service=createImageService(db,directory,()=>time);
  const source=sharp({create:{width:100,height:60,channels:3,background:'white'}});
  for(const format of ['png','jpeg','webp'] as const){
   const bytes=await source.clone().toFormat(format).toBuffer();
   const image=await service.upload('a',bytes.toString('base64'),`image/${format}`);
   expect(image.width).toBe(100);expect(image.height).toBe(60);
   expect((await sharp(await service.read('a',image.id)).metadata()).format).toBe('webp');
   expect((await sharp(await service.read('a',image.id)).metadata()).exif).toBeUndefined();
   await expect(service.read('b',image.id)).rejects.toMatchObject({status:404});
   await expect(service.remove('b',image.id)).rejects.toMatchObject({status:404});
   await service.remove('a',image.id);
  }
  await expect(service.read('a','../../.env')).rejects.toMatchObject({status:404});
  const png=await source.png().toBuffer();
  await expect(service.upload('a',png.toString('base64'),'image/jpeg')).rejects.toMatchObject({code:'INVALID_IMAGE'});
  await expect(service.upload('a',Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64'),'image/png')).rejects.toMatchObject({code:'INVALID_IMAGE'});
  await expect(service.upload('a',Buffer.from('not an image').toString('base64'),'image/png')).rejects.toMatchObject({code:'INVALID_IMAGE'});
  await expect(service.upload('a','A'.repeat(11184816),'image/png')).rejects.toMatchObject({code:'INVALID_IMAGE'});
  const oversized=await sharp({create:{width:4000,height:4000,channels:3,background:'white'}}).png().toBuffer();
  await expect(service.upload('a',oversized.toString('base64'),'image/png')).rejects.toMatchObject({code:'INVALID_IMAGE'});
  const saved=await service.upload('a',png.toString('base64'),'image/png');
  time+=86400001;
  await expect(service.read('a',saved.id)).rejects.toMatchObject({status:404});
  await service.cleanup();expect(await readdir(directory)).toHaveLength(0);
 }finally{db.close();await rm(directory,{recursive:true,force:true});}
});
