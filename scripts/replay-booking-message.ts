import 'dotenv/config';
import { connect } from 'amqplib';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { MessageReplay } from '../src/core/messaging/services/message-replay.service';
import { RabbitMqPublisherAdapter } from '../src/core/messaging/adapters/rabbitmq-publisher.adapter';
import { RabbitPublisherChannel } from '../src/core/messaging/adapters/rabbit-publisher-channel';
import { readMessagingConfig } from '../src/core/messaging/services/messaging-config.service';
async function main(){
  const [sourceQueue,eventId,reason,limit='100']=process.argv.slice(2);
  const secret=process.env.JWT_SECRET,token=process.env.MESSAGING_ADMIN_JWT;
  if(!secret||!token)throw new Error('Thiếu thông tin xác thực quản trị viên.');
  const claims=await new JwtService().verifyAsync(token,{secret,algorithms:['HS256']});
  if(typeof claims.sub!=='string'||typeof claims.exp!=='number'||claims.purpose)throw new Error('Token không hợp lệ.');
  const cfg=readMessagingConfig({...process.env,APP_ROLE:'worker'});
  const db=await new DataSource({type:'postgres',host:process.env.DB_HOST,port:Number(process.env.DB_PORT||5432),
    username:process.env.DB_USERNAME,password:process.env.DB_PASSWORD,database:process.env.DB_DATABASE,
    ssl:process.env.DB_SSL==='true'?{rejectUnauthorized:true}:false}).initialize();
  let conn:Awaited<ReturnType<typeof connect>>;
  try{
    conn=await connect(cfg.amqpUrl);conn.on('error',()=>{});
    const ch=await conn.createConfirmChannel();ch.on('error',()=>{});
    console.log(await new MessageReplay(db,ch,new RabbitMqPublisherAdapter(new RabbitPublisherChannel().bind(ch))).replay({sourceQueue,eventId,operatorId:claims.sub,reason,limit:Number(limit)}));
  }finally{await conn?.close().catch(()=>{});await db.destroy();}
}
main().catch(()=>{console.error('Không thể phát lại. Kiểm tra quyền, queue, eventId và lý do.');process.exitCode=1;});
