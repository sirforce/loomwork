using Microsoft.Extensions.DependencyInjection;

namespace Loomwork.Client;

public static class ServiceCollectionExtensions
{
    /// <summary>
    /// Registers <see cref="LoomworkClient"/> as a typed HttpClient (pooled handlers via IHttpClientFactory).
    /// </summary>
    public static IHttpClientBuilder AddLoomworkClient(this IServiceCollection services, Action<LoomworkOptions> configure)
    {
        var options = new LoomworkOptions();
        configure(options);
        services.AddSingleton(options);
        return services.AddHttpClient<LoomworkClient>();
    }
}
