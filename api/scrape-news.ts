// File: /api/scrape-news.ts
import { createClient } from '@supabase/supabase-js';
import fetch from 'node-fetch';
import * as cheerio from 'cheerio';
import OpenAI from 'openai';

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_KEY!
);

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY!
});

const HOME_URL = 'https://theshillongtimes.com/';

export default async function handler(req, res) {
  try {
    // 1️⃣ Fetch homepage HTML
    const homepage = await fetch(HOME_URL);
    const html = await homepage.text();
    const $ = cheerio.load(html);

    const articles: {
      title: string;
      link: string;
      image: string;
      published_at: string;
    }[] = [];

    // 2️⃣ Get article links from homepage
    $('h3 a').each((_, el) => {
      const title = $(el).text().trim();
      let link = $(el).attr('href');
      if (!title || !link) return;

      // Ensure full URL
      if (!link.startsWith('http')) link = `https://theshillongtimes.com${link}`;
      articles.push({ title, link, image: '', published_at: new Date().toISOString() });
    });

    let insertedCount = 0;

    // 3️⃣ Fetch each article page
    for (const article of articles) {
      try {
        const articlePage = await fetch(article.link);
        const pageHtml = await articlePage.text();
        const $$ = cheerio.load(pageHtml);

        // Extract image from meta or first article img
        const image =
          $$('meta[property="og:image"]').attr('content') ||
          $$('article img').first().attr('src') ||
          '';

        article.image = image;

        // Extract published date from <time> or default
        const date =
          $$('time').attr('datetime') ||
          $$('meta[property="article:published_time"]').attr('content') ||
          new Date().toISOString();
        article.published_at = date;

        // Extract main text for AI summary
        const text =
          $$('meta[property="og:description"]').attr('content') ||
          $$('article p').map((i, el) => $$(el).text()).get().join(' ');

        // 4️⃣ Generate AI summary
        const summaryResponse = await openai.chat.completions.create({
          model: 'gpt-4o-mini',
          messages: [
            {
              role: 'user',
              content: `Write a concise 1-paragraph summary of the following article:\n\n${text}`
            }
          ],
          temperature: 0.7
        });

        const summary = summaryResponse.choices[0].message.content;

        // 5️⃣ Upsert into Supabase
        const { error } = await supabase
          .from('news_summaries')
          .upsert(
            {
              title: article.title,
              summary,
              link: article.link,
              published_at: article.published_at,
              image: article.image
            },
            { onConflict: ['link'] }
          );

        if (!error) insertedCount++;
      } catch (articleErr) {
        console.error('Article error:', article.link, articleErr);
      }
    }

    res.status(200).json({
      message: `Processed ${articles.length} articles. Inserted/Updated: ${insertedCount}`
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
}
