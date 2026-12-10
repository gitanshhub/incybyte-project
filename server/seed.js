import {hashPassword} from './app.js';
export function seed(db){
 for(const [name,email,role] of [['Alex Morgan','demo@gather.local','user'],['Gather Admin','admin@gather.local','admin']])if(!db.prepare('SELECT id FROM users WHERE email=?').get(email))db.prepare('INSERT INTO users(name,email,password,role) VALUES(?,?,?,?)').run(name,email,hashPassword('GatherDemo2026!'),role);
 if(db.prepare('SELECT COUNT(*) AS n FROM events').get().n)return;
 const events=[
 ['NIGHT-01','Under the city lights','The Glasshouse, Brooklyn','Music',3,45,120,'An intimate night of live music, new discoveries, and good company. Three incredible artists, one unforgettable stage.','photo-1470229722913-7c0e2dbbafd3'],
 ['DESIGN-02','Design for what’s next','Studio 45, Manhattan','Conference',5,85,48,'A day of big ideas with the people shaping our creative future. Talks, conversations, and hands-on workshops.','photo-1505373877841-8d25f7d46678'],
 ['TASTE-03','A taste of the neighborhood','The Foundry, Queens','Food & Drink',7,35,32,'Meet the makers and discover local favorites at a delicious celebration of the neighborhood.','photo-1414235077428-338989a2e8c0'],
 ['ART-04','Beyond the canvas','Forma Gallery, Chelsea','Arts & Culture',9,20,64,'An evening of contemporary art, fresh perspectives, and conversations with emerging artists.','photo-1579783902614-a3fb3927b6a5'],
 ['RUN-05','Sunday social run','Prospect Park, Brooklyn','Sports',10,0,200,'Find your pace and your people. A relaxed community 5K followed by coffee in the park. All levels welcome.','photo-1552674605-db6ffd4facb5'],
 ['JAZZ-06','Jazz after hours','Blue Note Room, Manhattan','Music',12,55,0,'Settle into a soulful evening of improvisation, classic cocktails, and extraordinary musicians.','photo-1511192336575-5a79af67a629']
 ];
 for(const [code,name,venue,category,days,price,seats,description,img] of events){const date=new Date();date.setUTCDate(date.getUTCDate()+days);date.setUTCHours(19,0,0,0);db.prepare('INSERT INTO events(code,name,venue,category,date,priceCents,seats,description,image) VALUES(?,?,?,?,?,?,?,?,?)').run(code,name,venue,category,date.toISOString(),price*100,seats,description,`https://images.unsplash.com/${img}?auto=format&fit=crop&w=1000&q=85`);}
}
