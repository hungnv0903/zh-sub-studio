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

  async create(dto: CreateSeriesDto): Promise<SeriesDocument> {
    return this.seriesModel.create({
      title: dto.title,
      preset: dto.preset ?? 'xianxia_costume',
      glossary: dto.glossary ?? [],
      pronounRules: dto.pronounRules ?? [],
    });
  }

  async findAll(): Promise<SeriesDocument[]> {
    return this.seriesModel.find().sort({ updatedAt: -1 }).exec();
  }

  async findById(id: string): Promise<SeriesDocument> {
    const doc = await this.seriesModel.findById(id).exec();
    if (!doc) {
      throw new NotFoundException(`Series "${id}" not found.`);
    }
    return doc;
  }

  async update(id: string, dto: UpdateSeriesDto): Promise<SeriesDocument> {
    const updated = await this.seriesModel
      .findByIdAndUpdate(id, { $set: dto }, { new: true, runValidators: true })
      .exec();

    if (!updated) {
      throw new NotFoundException(`Series "${id}" not found.`);
    }
    return updated;
  }

  async remove(id: string): Promise<{ deleted: true; id: string }> {
    const deleted = await this.seriesModel.findByIdAndDelete(id).exec();
    if (!deleted) {
      throw new NotFoundException(`Series "${id}" not found.`);
    }
    return { deleted: true, id };
  }
}
