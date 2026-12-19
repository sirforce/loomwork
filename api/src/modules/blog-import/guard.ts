/**
 * A look at the shape of an export before the XML parser gets it (spec 074).
 *
 * The parser builds a whole tag, with all its attributes, before it tells anyone: one tag with megabytes of
 * attributes costs gigabytes of memory and seconds of a blocked process, and limits set on what the parser hands
 * over come too late. It also keeps going to the end of the piece it was given after an error. So each piece of
 * the file passes here first, and a piece that breaks a limit never reaches the parser.
 *
 * What is bounded: the length of one tag (attributes included), of one comment or processing instruction, of
 * one run of text or CDATA, and the nesting depth. A declaration (`<!DOCTYPE`, `<!ENTITY`, …) ends the read.
 * This is not a parser: it finds where constructs begin and end, with quotes respected, and nothing more.
 */
import { BlogExportError } from './errors.js';

export interface GuardLimits {
  /** Characters of one tag, from `<` to `>` */
  maxTag: number;
  /** Characters of one comment or processing instruction */
  maxAside: number;
  /** Characters of one run of text or one CDATA section */
  maxRun: number;
  maxDepth: number;
}

type State = 'text' | 'open' | 'tag' | 'cdata' | 'comment' | 'pi';

export class StructureGuard {
  private state: State = 'text';
  /** Length so far of the construct being read */
  private run = 0;
  /** What has been read after `<`, until the kind of construct is known */
  private opener = '';
  private quote = '';
  private closing = false;
  private last = '';
  /** Trailing `]` or `-` or `?` seen, for the end of CDATA, a comment, a processing instruction */
  private ending = 0;
  private depth = 0;

  constructor(private readonly limits: GuardLimits) {}

  private tooLong(what: string): never {
    throw new BlogExportError('TOO_LARGE', `This file has ${what} far larger than an export file has. It was not read.`);
  }

  check(piece: string): void {
    const { maxTag, maxAside, maxRun, maxDepth } = this.limits;
    let i = 0;
    const n = piece.length;
    while (i < n) {
      switch (this.state) {
        case 'text': {
          const at = piece.indexOf('<', i);
          const end = at === -1 ? n : at;
          this.run += end - i;
          if (this.run > maxRun) this.tooLong('a run of text');
          i = end;
          if (at !== -1) {
            this.state = 'open';
            this.opener = '';
            this.run = 1;
            i++;
          }
          break;
        }
        case 'open': {
          // Enough of what follows `<` to know what it is: `!--`, `![CDATA[`, `?`, `!` something, or a tag
          this.opener += piece[i]!;
          i++;
          this.run++;
          const o = this.opener;
          if (o === '?') {
            this.state = 'pi';
            this.ending = 0;
          } else if (o[0] === '!') {
            if (o === '!--') {
              this.state = 'comment';
              this.ending = 0;
            } else if (o === '![CDATA[') {
              this.state = 'cdata';
              this.ending = 0;
              this.run = 0;
            } else if (!'!--'.startsWith(o) && !'![CDATA['.startsWith(o)) {
              throw new BlogExportError('DOCTYPE', 'This file has a document type declaration (<!DOCTYPE …>). An export file has none, and one is never read: it is how a file asks a parser to expand or fetch things.');
            }
          } else {
            this.state = 'tag';
            this.closing = o === '/';
            this.quote = '';
            this.last = o;
            if (o === '>') {
              // `<>`: not XML; the parser will say so
              this.state = 'text';
              this.run = 0;
            }
          }
          break;
        }
        case 'tag': {
          while (i < n) {
            const c = piece[i]!;
            i++;
            this.run++;
            if (this.run > maxTag) this.tooLong('a tag');
            if (this.quote) {
              if (c === this.quote) this.quote = '';
            } else if (c === '"' || c === "'") {
              this.quote = c;
            } else if (c === '>') {
              if (this.closing) this.depth = Math.max(0, this.depth - 1);
              else if (this.last !== '/') {
                this.depth++;
                if (this.depth > maxDepth) throw new BlogExportError('TOO_DEEP', 'This file is nested more deeply than an export file is.');
              }
              this.state = 'text';
              this.run = 0;
              break;
            }
            this.last = c;
          }
          break;
        }
        case 'cdata':
        case 'comment':
        case 'pi': {
          const mark = this.state === 'cdata' ? ']' : this.state === 'comment' ? '-' : '?';
          const need = this.state === 'pi' ? 1 : 2;
          const limit = this.state === 'cdata' ? maxRun : maxAside;
          while (i < n) {
            if (this.ending === 0) {
              const at = piece.indexOf(mark, i);
              const end = at === -1 ? n : at;
              this.run += end - i;
              if (this.run > limit) this.tooLong(this.state === 'cdata' ? 'a run of text' : 'a comment');
              i = end;
              if (at === -1) break;
            }
            const c = piece[i]!;
            i++;
            this.run++;
            if (this.run > limit) this.tooLong(this.state === 'cdata' ? 'a run of text' : 'a comment');
            if (c === mark) this.ending++;
            else if (c === '>' && this.ending >= need) {
              this.state = 'text';
              this.run = 0;
              this.ending = 0;
              break;
            } else this.ending = 0;
          }
          break;
        }
      }
    }
  }
}
