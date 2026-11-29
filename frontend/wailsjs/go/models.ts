export namespace models {
	
	export class AppInfo {
	    name: string;
	    version: string;
	    dataDir: string;
	    githubUrl: string;
	    telegramUrl: string;
	    author: string;
	
	    static createFrom(source: any = {}) {
	        return new AppInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.version = source["version"];
	        this.dataDir = source["dataDir"];
	        this.githubUrl = source["githubUrl"];
	        this.telegramUrl = source["telegramUrl"];
	        this.author = source["author"];
	    }
	}
	export class SiblingChapter {
	    path: string;
	    title: string;
	    sourceType: string;
	    extension: string;
	    isCurrent: boolean;
	    index: number;
	
	    static createFrom(source: any = {}) {
	        return new SiblingChapter(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.path = source["path"];
	        this.title = source["title"];
	        this.sourceType = source["sourceType"];
	        this.extension = source["extension"];
	        this.isCurrent = source["isCurrent"];
	        this.index = source["index"];
	    }
	}
	export class PageInfo {
	    index: number;
	    name: string;
	    url: string;
	    width: number;
	    height: number;
	    sizeBytes: number;
	
	    static createFrom(source: any = {}) {
	        return new PageInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.index = source["index"];
	        this.name = source["name"];
	        this.url = source["url"];
	        this.width = source["width"];
	        this.height = source["height"];
	        this.sizeBytes = source["sizeBytes"];
	    }
	}
	export class ChapterSummary {
	    id: string;
	    title: string;
	    path: string;
	    parentDir: string;
	    sourceType: string;
	    extension: string;
	    pageCount: number;
	    sizeBytes: number;
	    lastPage: number;
	    lastScrollRatio: number;
	
	    static createFrom(source: any = {}) {
	        return new ChapterSummary(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.path = source["path"];
	        this.parentDir = source["parentDir"];
	        this.sourceType = source["sourceType"];
	        this.extension = source["extension"];
	        this.pageCount = source["pageCount"];
	        this.sizeBytes = source["sizeBytes"];
	        this.lastPage = source["lastPage"];
	        this.lastScrollRatio = source["lastScrollRatio"];
	    }
	}
	export class ChapterContent {
	    chapter: ChapterSummary;
	    pages: PageInfo[];
	    siblings: SiblingChapter[];
	    loadMs: number;
	
	    static createFrom(source: any = {}) {
	        return new ChapterContent(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.chapter = this.convertValues(source["chapter"], ChapterSummary);
	        this.pages = this.convertValues(source["pages"], PageInfo);
	        this.siblings = this.convertValues(source["siblings"], SiblingChapter);
	        this.loadMs = source["loadMs"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class HistoryEntry {
	    id: string;
	    title: string;
	    path: string;
	    sourceType: string;
	    lastPage: number;
	    totalPages: number;
	    scrollRatio: number;
	    updatedAt: string;
	    bookmarked: boolean;
	
	    static createFrom(source: any = {}) {
	        return new HistoryEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.title = source["title"];
	        this.path = source["path"];
	        this.sourceType = source["sourceType"];
	        this.lastPage = source["lastPage"];
	        this.totalPages = source["totalPages"];
	        this.scrollRatio = source["scrollRatio"];
	        this.updatedAt = source["updatedAt"];
	        this.bookmarked = source["bookmarked"];
	    }
	}
	export class ImageFilters {
	    brightness: number;
	    contrast: number;
	    warmth: number;
	    grayscale: boolean;
	    invert: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ImageFilters(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.brightness = source["brightness"];
	        this.contrast = source["contrast"];
	        this.warmth = source["warmth"];
	        this.grayscale = source["grayscale"];
	        this.invert = source["invert"];
	    }
	}
	export class OpenResult {
	    chapters: ChapterSummary[];
	    active?: ChapterContent;
	    errors: string[];
	
	    static createFrom(source: any = {}) {
	        return new OpenResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.chapters = this.convertValues(source["chapters"], ChapterSummary);
	        this.active = this.convertValues(source["active"], ChapterContent);
	        this.errors = source["errors"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	export class ReaderSettings {
	    language: string;
	    theme: string;
	    zoom: number;
	    fitMode: string;
	    readerMode: string;
	    readingDirection: string;
	    pageGap: number;
	    maxContentWidth: number;
	    autoScrollSpeed: number;
	    autoDiscoverSiblings: boolean;
	    autoNextChapter: boolean;
	    showPageNumbers: boolean;
	    sidebarOpen: boolean;
	    filters: ImageFilters;
	    windowWidth: number;
	    windowHeight: number;
	    windowMaximized: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ReaderSettings(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.language = source["language"];
	        this.theme = source["theme"];
	        this.zoom = source["zoom"];
	        this.fitMode = source["fitMode"];
	        this.readerMode = source["readerMode"];
	        this.readingDirection = source["readingDirection"];
	        this.pageGap = source["pageGap"];
	        this.maxContentWidth = source["maxContentWidth"];
	        this.autoScrollSpeed = source["autoScrollSpeed"];
	        this.autoDiscoverSiblings = source["autoDiscoverSiblings"];
	        this.autoNextChapter = source["autoNextChapter"];
	        this.showPageNumbers = source["showPageNumbers"];
	        this.sidebarOpen = source["sidebarOpen"];
	        this.filters = this.convertValues(source["filters"], ImageFilters);
	        this.windowWidth = source["windowWidth"];
	        this.windowHeight = source["windowHeight"];
	        this.windowMaximized = source["windowMaximized"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

