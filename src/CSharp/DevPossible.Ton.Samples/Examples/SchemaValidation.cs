using System;
using System.Threading.Tasks;
using DevPossible.Ton;

namespace DevPossible.Ton.Samples.Examples
{
    public static class SchemaValidation
    {
        public static async Task RunAsync()
        {
            Console.WriteLine("=== Schema Validation Example ===\n");
            Console.WriteLine("1. Embedded schema validation");
            const string schema = @"
                #! {(User)
                    /username = string(required, minLength(3), maxLength(20)),
                    /age = int(required, range(0, 150)),
                    /email = string(required, format(email))
                }";

            var parser = new TonParser();

            // Valid document
            var validTon = @"{(User)
                username = 'john_doe',
                age = 30,
                email = 'john@example.com',
                premium = true
            }";

            var validDoc = parser.Parse(validTon + schema);
            Console.WriteLine($"   First document valid = {validDoc.Validate().IsValid}");

            // Invalid document
            var invalidTon = @"{(User)
                username = 'jo',  // Too short
                age = 200,        // Too old
                email = 'invalid-email'  // Invalid format
            }";

            var invalidDoc = parser.Parse(invalidTon + schema);
            var result = invalidDoc.Validate();
            Console.WriteLine($"   Second document valid = {result.IsValid}");
            foreach (var error in result.Errors)
                Console.WriteLine($"   {error}");

            // Example 2: Demonstrate parsing with type annotations
            Console.WriteLine("\n2. Parsing with type annotations:");
            var productTon = @"{(Product)
                name = 'Laptop',
                price = 999.99,
                category = |electronics|,
                quantity = 2
            }";

            var productDoc = parser.Parse(productTon);
            Console.WriteLine($"   Product parsed: {productDoc.RootObject.GetProperty("name")}");
            Console.WriteLine($"   Class name: {productDoc.RootObject.ClassName}");

            // Example 3: Arrays with type hints
            Console.WriteLine("\n3. Arrays with type hints:");
            var arrayTon = @"{
                tags = [$'tech', 'programming', 'dotnet'],
                scores = [%85, 92, 78, 95]
            }";

            var arrayDoc = parser.Parse(arrayTon);
            var tag = arrayDoc.RootObject.GetProperty("tags")?.GetArrayElement(0);
            var score = arrayDoc.RootObject.GetProperty("scores")?.GetArrayElement(0);
            Console.WriteLine($"   First tag type hint = {tag?.TypeHint}");
            Console.WriteLine($"   First score type hint = {score?.TypeHint}");

            // Example 4: Business logic validation (manual)
            Console.WriteLine("\n4. Manual business logic validation:");

            var dateRangeTon = @"{
                startDate = '2024-01-01',
                endDate = '2024-12-31'
            }";

            var dateDoc = parser.Parse(dateRangeTon);
            var start = dateDoc.RootObject.GetProperty("startDate")?.ToString();
            var end = dateDoc.RootObject.GetProperty("endDate")?.ToString();

            if (DateTime.TryParse(start, out var startDate) && DateTime.TryParse(end, out var endDate))
            {
                if (endDate >= startDate)
                {
                    Console.WriteLine("   ✓ Date range is valid");
                }
                else
                {
                    Console.WriteLine("   ✗ End date must be after start date");
                }
            }

            Console.WriteLine("\n5. Schema structure");
            Console.WriteLine(schema);

            await Task.CompletedTask;
        }
    }
}
