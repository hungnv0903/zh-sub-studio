import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { CreateSeriesDto, UpdateSeriesDto } from './dto/series.dto';
import { Series, type SeriesDocument } from './schemas/series.schema';

@Injectable()
export class SeriesService {
  constructor(
    @InjectModel(Series.name)
    private readonly seriesModel: Model<SeriesDocument>,
  ) {}

  async create(dto: CreateSeriesDto, userId?: string): Promise<SeriesDocument> {
    return this.seriesModel.create({
      userId,
      title: dto.title,
      preset: dto.preset ?? 'xianxia_costume',
      glossary: dto.glossary ?? [],
      pronounRules: dto.pronounRules ?? [],
    });
  }

  async findAll(userId?: string): Promise<SeriesDocument[]> {
    const filter = userId ? { userId } : {};
    return this.seriesModel.find(filter).sort({ updatedAt: -1 }).exec();
  }

  async findById(id: string, userId?: string): Promise<SeriesDocument> {
    const doc = await this.seriesModel.findById(id).exec();
    if (!doc || (userId && doc.userId !== userId)) {
      throw new NotFoundException(`Series "${id}" not found.`);
    }
    return doc;
  }

  async update(
    id: string,
    dto: UpdateSeriesDto,
    userId?: string,
  ): Promise<SeriesDocument> {
    const filter = userId ? { _id: id, userId } : { _id: id };
    const updated = await this.seriesModel
      .findOneAndUpdate(filter, { $set: dto }, { new: true, runValidators: true })
      .exec();

    if (!updated) {
      throw new NotFoundException(`Series "${id}" not found.`);
    }
    return updated;
  }

  async remove(
    id: string,
    userId?: string,
  ): Promise<{ deleted: true; id: string }> {
    const filter = userId ? { _id: id, userId } : { _id: id };
    const deleted = await this.seriesModel.findOneAndDelete(filter).exec();
    if (!deleted) {
      throw new NotFoundException(`Series "${id}" not found.`);
    }
    return { deleted: true, id };
  }
}
