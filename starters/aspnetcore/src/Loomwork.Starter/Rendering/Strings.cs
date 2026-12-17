namespace Loomwork.Starter.Rendering;

/// <summary>Interface strings for the starter's own chrome. Add a locale by adding a dictionary.</summary>
public static class Strings
{
    private static readonly Dictionary<string, Dictionary<string, string>> All = new()
    {
        ["en"] = new()
        {
            ["skip"] = "Skip to content", ["menu"] = "Menu", ["close_menu"] = "Close menu", ["language"] = "Language", ["yes"] = "Yes", ["no"] = "No",
            ["home"] = "Home", ["blog"] = "Blog", ["faq"] = "FAQ", ["read_more"] = "Read more", ["learn_more"] = "Learn more",
            ["previous"] = "Newer posts", ["next"] = "Older posts", ["page_of"] = "Page {0} of {1}",
            ["related"] = "Related posts", ["more_posts"] = "More posts", ["previous_post"] = "Previous post", ["next_post"] = "Next post", ["written_by"] = "Written by", ["posts_by"] = "Posts by {0}",
            ["category"] = "Category: {0}", ["tag"] = "Tag: {0}", ["all_posts"] = "All posts", ["categories"] = "Categories",
            ["tags"] = "Tags", ["no_posts"] = "No posts yet.", ["preview"] = "Preview mode: you are seeing unpublished drafts.",
            ["exit_preview"] = "Exit preview", ["not_found"] = "Page not found",
            ["not_found_text"] = "The page you were looking for doesn't exist or has moved.", ["back_home"] = "Back to the home page",
            ["faq_title"] = "Frequently asked questions", ["contact"] = "Contact", ["email"] = "Email", ["phone"] = "Phone",
            ["address"] = "Address", ["hours"] = "Hours", ["send"] = "Send message", ["name"] = "Name", ["message"] = "Message",
            ["topic"] = "Topic", ["write_to_us"] = "Write to us", ["min_read"] = "{0} min read", ["rss"] = "RSS feed", ["view_all"] = "View all",
            ["error"] = "Something went wrong", ["error_text"] = "We couldn't load this page. Please try again in a moment.",
        },
        ["fr"] = new()
        {
            ["skip"] = "Aller au contenu", ["menu"] = "Menu", ["close_menu"] = "Fermer le menu", ["language"] = "Langue", ["yes"] = "Oui", ["no"] = "Non",
            ["home"] = "Accueil", ["blog"] = "Blog", ["faq"] = "FAQ", ["read_more"] = "Lire la suite", ["learn_more"] = "En savoir plus",
            ["previous"] = "Articles plus récents", ["next"] = "Articles plus anciens", ["page_of"] = "Page {0} sur {1}",
            ["related"] = "Articles liés", ["more_posts"] = "Autres articles", ["previous_post"] = "Article précédent", ["next_post"] = "Article suivant", ["written_by"] = "Écrit par", ["posts_by"] = "Articles de {0}",
            ["category"] = "Catégorie : {0}", ["tag"] = "Mot-clé : {0}", ["all_posts"] = "Tous les articles", ["categories"] = "Catégories",
            ["tags"] = "Mots-clés", ["no_posts"] = "Aucun article pour le moment.", ["preview"] = "Mode aperçu : vous voyez des brouillons non publiés.",
            ["exit_preview"] = "Quitter l'aperçu", ["not_found"] = "Page introuvable",
            ["not_found_text"] = "Cette page n'existe pas ou a été déplacée.", ["back_home"] = "Retour à l'accueil",
            ["faq_title"] = "Questions fréquentes", ["contact"] = "Contact", ["email"] = "E-mail", ["phone"] = "Téléphone",
            ["address"] = "Adresse", ["hours"] = "Horaires", ["send"] = "Envoyer", ["name"] = "Nom", ["message"] = "Message",
            ["topic"] = "Sujet", ["write_to_us"] = "Nous écrire", ["min_read"] = "{0} min de lecture", ["rss"] = "Flux RSS", ["view_all"] = "Tout voir",
            ["error"] = "Une erreur est survenue", ["error_text"] = "Impossible de charger cette page. Réessayez dans un instant.",
        },
    };

    public static string T(string locale, string key, params object[] args)
    {
        var lang = locale.Split('-')[0];
        var text = All.TryGetValue(lang, out var d) && d.TryGetValue(key, out var s) ? s : All["en"].GetValueOrDefault(key, key);
        return args.Length > 0 ? string.Format(System.Globalization.CultureInfo.InvariantCulture, text, args) : text;
    }

    public static string LanguageName(string locale)
    {
        try
        {
            var c = System.Globalization.CultureInfo.GetCultureInfo(locale);
            var n = c.NativeName.Split(' ')[0];
            return n.Length > 0 ? char.ToUpper(n[0]) + n[1..] : locale;
        }
        catch (System.Globalization.CultureNotFoundException) { return locale.ToUpperInvariant(); }
    }
}
