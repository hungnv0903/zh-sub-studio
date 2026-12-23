import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type UserDocument = HydratedDocument<User>;

@Schema({ timestamps: true, collection: 'users' })
export class User {
  @Prop({ type: String, required: true, unique: true, lowercase: true, trim: true })
  email!: string;

  @Prop({ type: String, required: true })
  passwordHash!: string;

  @Prop({ type: Number, required: true, default: 5000 })
  dailyLineLimit!: number;

  @Prop({ type: Number, required: true, default: 0 })
  dailyLinesUsed!: number;

  @Prop({ type: String, required: true, default: () => new Date().toISOString().slice(0, 10) })
  quotaDate!: string;
}

export const UserSchema = SchemaFactory.createForClass(User);
